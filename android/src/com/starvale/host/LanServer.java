package com.starvale.host;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;

import fi.iki.elonen.NanoHTTPD;
import fi.iki.elonen.NanoHTTPD.Response.Status;
import fi.iki.elonen.NanoWSD;
import fi.iki.elonen.NanoWSD.WebSocketFrame;
import fi.iki.elonen.NanoWSD.WebSocketFrame.OpCode;

import java.io.BufferedOutputStream;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PushbackInputStream;
import java.net.InetAddress;
import java.net.Socket;
import java.net.SocketException;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CharsetEncoder;
import java.nio.charset.StandardCharsets;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.zip.CRC32;
import java.util.zip.DeflaterOutputStream;
import java.util.zip.GZIPOutputStream;

/** LAN-only transport. Each peer's callbacks run in order on its HTTP reader thread. */
public final class LanServer extends NanoHTTPD {
    public interface Listener {
        void connect(String id);
        void message(String id, String text);
        void disconnect(String id);
    }

    private static final int MAX_CLIENTS = 24;
    private static final int MAX_MESSAGE = 4096;
    private static final int MAX_QUEUED_CHARS = 512 * 1024;
    private static final int SOCKET_BUFFER = 8192;
    private static final long PING_INTERVAL = TimeUnit.SECONDS.toNanos(8);
    private final Listener listener;
    private final ThreadLocal<Socket> requestSocket = new ThreadLocal<>();
    private final AtomicLong sequence = new AtomicLong();
    private final ConcurrentHashMap<String, Client> clients = new ConcurrentHashMap<>();
    private final Map<String, byte[]> qrCache = new HashMap<>();
    private final byte[] template;
    private final int headEnd;
    private byte[] page, compressed;
    private volatile String origin;

    public LanServer(String ip, int port, byte[] gameHtml, Listener listener) throws IOException {
        super(ip, port);
        if (ip == null || !ip.matches("[0-9]+(\\.[0-9]+){3}")) throw new IOException("IPv4 address required");
        InetAddress local = InetAddress.getByName(ip);
        if (!local.isSiteLocalAddress() && !local.isLinkLocalAddress() && !local.isLoopbackAddress()) {
            throw new IOException("A private LAN address is required");
        }
        this.listener = listener;
        this.template = gameHtml;
        int head = new String(gameHtml, 0, Math.min(4096, gameHtml.length), StandardCharsets.ISO_8859_1)
                .indexOf("<head>");
        if (head < 0) throw new IOException("Missing game HTML head");
        headEnd = head + 6;
    }

    @Override public synchronized void start() throws IOException {
        if (origin != null) return;
        try {
            super.start(25_000, true);
            int port = getListeningPort();
            String base = "http://" + getHostname() + (port == 80 ? "" : ":" + port);
            byte[] tag = ("<meta name=\"star-lobby\" content=\"" + base + "/\">")
                    .getBytes(StandardCharsets.UTF_8);
            // Avoid decoding the multi-megabyte inline artwork to UTF-16.
            page = new byte[template.length + tag.length];
            System.arraycopy(template, 0, page, 0, headEnd);
            System.arraycopy(tag, 0, page, headEnd, tag.length);
            System.arraycopy(template, headEnd, page, headEnd + tag.length, template.length - headEnd);
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            try (GZIPOutputStream gzip = new GZIPOutputStream(buffer)) {
                gzip.write(page);
            }
            compressed = buffer.toByteArray();
            qrCache.clear();
            origin = base;
        } catch (IOException e) {
            super.stop();
            throw e;
        }
    }

    @Override public synchronized void stop() {
        origin = null;
        for (Client client : clients.values()) client.shutdown();
        super.stop();
    }

    /** Never write a socket on the simulation thread. Bound each peer's backlog independently. */
    public void send(String id, String text) {
        Client client = clients.get(id);
        if (client != null && !client.offer(text)) client.shutdown();
    }

    public void close(String id) {
        Client client = clients.get(id);
        if (client != null) client.shutdown();
    }

    @Override protected boolean useGzipWhenAccepted(Response response) {
        return false; // The compressed HTML is shared by all requests.
    }

    // NanoHTTPD doesn't expose the accepted socket in IHTTPSession. Keep it on
    // the request thread so only WebSocket upgrades change the TCP send buffer.
    @Override protected ClientHandler createClientHandler(Socket socket, InputStream input) {
        return new ClientHandler(input, socket) {
            @Override public void run() {
                requestSocket.set(socket);
                try { super.run(); }
                finally { requestSocket.remove(); }
            }
        };
    }

    @Override public Response serve(IHTTPSession request) {
        String base = origin;
        if (base == null) return error(Status.SERVICE_UNAVAILABLE);
        Map<String, String> headers = request.getHeaders();
        if (!base.equalsIgnoreCase("http://" + headers.get("host"))) return error(Status.FORBIDDEN);
        String path = request.getUri();
        boolean head = request.getMethod() == Method.HEAD;
        if (!head && request.getMethod() != Method.GET) return error(Status.METHOD_NOT_ALLOWED);
        if ("/ws".equals(path) && !head) return upgrade(request, base);
        byte[] data;
        String mime;
        boolean gzip = false;
        if ("/invite.png".equals(path)) {
            List<String> rooms = request.getParameters().get("room");
            String id = rooms == null || rooms.isEmpty() ? "" : rooms.get(0);
            try {
                data = qr(base + "/" + (id.matches("[0-9]{6}") ? "?room=" + id : ""));
            } catch (IOException | WriterException e) {
                return error(Status.INTERNAL_ERROR);
            }
            mime = "image/png";
        } else if ("/".equals(path) || "/index.html".equals(path) || "/lol".equals(path) || "/lol/".equals(path)) {
            String accept = headers.get("accept-encoding");
            gzip = accept != null && accept.matches("(?i)(.*,)?\\s*gzip\\s*(;\\s*q=(?!0(\\.0*)?\\s*(,|$))[0-9.]+)?\\s*(,.*)?");
            data = gzip ? compressed : page;
            mime = "text/html; charset=utf-8";
        } else {
            return error(Status.NOT_FOUND);
        }
        // NanoHTTPD 2.3.1 still reads fixed-length bodies on HEAD. Provide an empty stream.
        Response response = newFixedLengthResponse(Status.OK, mime,
                new ByteArrayInputStream(data, 0, head ? 0 : data.length), data.length);
        response.addHeader("Cache-Control", "no-store");
        response.addHeader("X-Star-Lobby", "1");
        if (mime.startsWith("text/")) response.addHeader("Vary", "Accept-Encoding");
        if (gzip) response.addHeader("Content-Encoding", "gzip");
        return response;
    }

    private static Response error(Status status) {
        return newFixedLengthResponse(status, MIME_PLAINTEXT, "");
    }

    private Response upgrade(IHTTPSession request, String base) {
        Map<String, String> headers = request.getHeaders();
        String from = headers.get("origin");
        if (from != null && !base.equalsIgnoreCase(from)) return error(Status.FORBIDDEN);
        String key = headers.get("sec-websocket-key");
        String connection = headers.get("connection");
        if (!"websocket".equalsIgnoreCase(headers.get("upgrade")) || connection == null
                || !connection.matches("(?i).*\\bupgrade\\b.*")
                || !"13".equals(headers.get("sec-websocket-version")) || key == null
                || !key.matches("[A-Za-z0-9+/]{22}==")) return error(Status.BAD_REQUEST);
        if (clients.size() >= MAX_CLIENTS) return error(Status.SERVICE_UNAVAILABLE);
        Socket socket = requestSocket.get();
        try {
            socket.setTcpNoDelay(true);
            // Let the writer see congestion while old snapshots are still replaceable.
            socket.setSendBufferSize(SOCKET_BUFFER);
        } catch (SocketException ignored) {
            // Socket options are hints. Keep the platform defaults if unavailable.
        }
        Response response = new Response(Status.SWITCH_PROTOCOL, null, null, 0) {
            @Override protected void send(OutputStream out) {
                super.send(out);
                Client client = new Client(request.getInputStream(), out);
                synchronized (clients) {
                    if (origin == null || clients.size() >= MAX_CLIENTS) {
                        client.shutdown();
                        return;
                    }
                    clients.put(client.id, client);
                }
                client.run();
            }
        };
        response.addHeader("Upgrade", "websocket");
        response.addHeader("Connection", "Upgrade");
        try {
            response.addHeader("Sec-WebSocket-Accept", NanoWSD.makeAcceptKey(key));
        } catch (NoSuchAlgorithmException e) {
            return error(Status.INTERNAL_ERROR);
        }
        return response;
    }

    private final class Client {
        final String id = Long.toString(sequence.incrementAndGet());
        final ArrayDeque<String> outbox = new ArrayDeque<>();
        int queuedChars;
        String motion;
        final AtomicBoolean closed = new AtomicBoolean();
        final PushbackInputStream in;
        final OutputStream out;
        final Thread writer;
        final CharsetEncoder encoder = StandardCharsets.UTF_8.newEncoder();
        final ByteBuffer packet = ByteBuffer.allocate(8192);

        Client(InputStream input, OutputStream output) {
            in = new PushbackInputStream(input, 4);
            out = output;
            writer = new Thread(this::writeLoop, "Starvale-WS-" + id);
            writer.setDaemon(true);
        }

        boolean offer(String text) {
            // Match only the exact empty-event, non-terminal snapshot in host.ts.
            // An unknown format must be retained, as must every event and result.
            boolean replaceable = text.startsWith("{\"type\":\"frame\",")
                    && text.endsWith(",\"winner\":null,\"events\":[]}");
            synchronized (outbox) {
                boolean wake = outbox.isEmpty() && motion == null;
                if (replaceable) {
                    motion = text;
                } else {
                    // Bound reliable data separately. A persistently stalled peer
                    // must reconnect rather than see an incomplete event stream.
                    if (text.length() > MAX_QUEUED_CHARS - queuedChars || outbox.size() >= 512) return false;
                    motion = null;
                    outbox.addLast(text);
                    queuedChars += text.length();
                }
                if (wake) outbox.notify();
                return true;
            }
        }

        private String next(long deadline) throws InterruptedException {
            synchronized (outbox) {
                while (true) {
                    long wait = deadline - System.nanoTime();
                    if (wait <= 0) return null;
                    if (!outbox.isEmpty()) {
                        String text = outbox.removeFirst();
                        queuedChars -= text.length();
                        return text;
                    }
                    if (motion != null) {
                        String text = motion;
                        motion = null;
                        return text;
                    }
                    TimeUnit.NANOSECONDS.timedWait(outbox, wait);
                }
            }
        }

        void shutdown() {
            if (!closed.compareAndSet(false, true)) return;
            writer.interrupt();
            try { in.close(); } catch (IOException ignored) { }
        }

        private void write(WebSocketFrame frame) throws IOException {
            int capacity = frame.getBinaryPayload().length + 10;
            synchronized (out) { frame.write(new BufferedOutputStream(out, capacity)); }
        }

        // Writer thread only. Encode directly behind the RFC 6455 header and
        // send one contiguous packet, without allocating a payload on every tick.
        private void writeText(String text) throws IOException {
            packet.clear();
            packet.position(4);
            if (!encoder.reset().encode(CharBuffer.wrap(text), packet, true).isUnderflow()) {
                // Large or unusual messages use NanoWSD's general-purpose framing.
                write(new WebSocketFrame(OpCode.Text, true, text));
                return;
            }
            int length = packet.position() - 4;
            int start = length < 126 ? 2 : 0;
            packet.put(start, (byte) 0x81); // FIN, unmasked text
            packet.put(start + 1, (byte) Math.min(length, 126));
            if (start == 0) packet.putShort(2, (short) length);
            synchronized (out) {
                out.write(packet.array(), start, packet.position() - start);
                out.flush();
            }
        }

        private void writeLoop() {
            long nextPing = System.nanoTime() + PING_INTERVAL;
            try {
                while (!closed.get()) {
                    String text = next(nextPing);
                    if (text == null) {
                        write(new WebSocketFrame(OpCode.Ping, true, new byte[0]));
                        nextPing = System.nanoTime() + PING_INTERVAL;
                    } else {
                        writeText(text);
                    }
                }
            } catch (InterruptedException stopped) {
                Thread.currentThread().interrupt();
            } catch (IOException disconnected) {
                // Closing the input also wakes the reader, which owns the disconnect callback.
            } finally {
                shutdown();
            }
        }

        void run() {
            try {
                writer.start();
                listener.connect(id);
                ByteArrayOutputStream fragments = null;
                CharsetDecoder decoder = StandardCharsets.UTF_8.newDecoder();
                byte[] prefix = new byte[4];
                while (!closed.get()) {
                    WebSocketFrame frame = readFrame(in, prefix);
                    byte[] data = frame.getBinaryPayload();
                    switch (frame.getOpCode()) {
                        case Ping: write(new WebSocketFrame(OpCode.Pong, true, data)); continue;
                        case Pong: continue;
                        case Close: write(new WebSocketFrame(OpCode.Close, true, data)); return;
                        case Text:
                            if (fragments != null) return;
                            if (!frame.isFin()) fragments = new ByteArrayOutputStream();
                            break;
                        case Continuation:
                            if (fragments == null) return;
                            break;
                        default: return; // Game commands are UTF-8 text only.
                    }
                    if (fragments != null) {
                        if (fragments.size() + data.length > MAX_MESSAGE) return;
                        fragments.write(data);
                        if (!frame.isFin()) continue;
                        data = fragments.toByteArray();
                        fragments = null;
                    }
                    listener.message(id, decoder.decode(ByteBuffer.wrap(data)).toString());
                }
            } catch (IOException disconnected) {
                // Includes timeout, EOF, and malformed frames.
            } finally {
                shutdown();
                clients.remove(id);
                listener.disconnect(id);
            }
        }
    }

    // NanoWSD allocates the declared payload before returning a frame. Check the
    // length prefix first so even an incomplete message stays within the budget.
    private static WebSocketFrame readFrame(PushbackInputStream in, byte[] prefix) throws IOException {
        int count = 2;
        for (int i = 0; i < count; i++) {
            int value = in.read();
            if (value < 0) throw new EOFException();
            prefix[i] = (byte) value;
            if (i == 1) {
                if ((value & 128) == 0 || (value & 127) == 127) throw new IOException("Invalid client frame");
                if ((value & 127) == 126) count = 4;
            }
        }
        if (count == 4 && ((prefix[2] & 255) * 256 + (prefix[3] & 255)) > MAX_MESSAGE) {
            throw new IOException("Message too large");
        }
        in.unread(prefix, 0, count);
        return WebSocketFrame.read(in);
    }

    // Grayscale PNG keeps the same invitation endpoint on Android and the JVM.
    private synchronized byte[] qr(String url) throws WriterException, IOException {
        byte[] cached = qrCache.get(url);
        if (cached != null) return cached;
        int size = 320;
        BitMatrix bits = new QRCodeWriter().encode(url, BarcodeFormat.QR_CODE, size, size);
        ByteArrayOutputStream pixels = new ByteArrayOutputStream();
        try (DeflaterOutputStream deflate = new DeflaterOutputStream(pixels)) {
            byte[] row = new byte[size + 1]; // leading zero selects the PNG "None" filter
            for (int y = 0; y < size; y++) {
                for (int x = 0; x < size; x++) row[x + 1] = bits.get(x, y) ? 0 : (byte) 255;
                deflate.write(row);
            }
        }
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        DataOutputStream png = new DataOutputStream(bytes);
        png.writeLong(0x89504E470D0A1A0AL);
        chunk(png, "IHDR", ByteBuffer.allocate(13).putInt(size).putInt(size).put((byte) 8).array());
        chunk(png, "IDAT", pixels.toByteArray());
        chunk(png, "IEND", new byte[0]);
        byte[] data = bytes.toByteArray();
        if (qrCache.size() >= 64) qrCache.clear();
        qrCache.put(url, data);
        return data;
    }

    private static void chunk(DataOutputStream png, String name, byte[] body) throws IOException {
        byte[] type = name.getBytes(StandardCharsets.US_ASCII);
        CRC32 crc = new CRC32();
        crc.update(type);
        crc.update(body);
        png.writeInt(body.length);
        png.write(type);
        png.write(body);
        png.writeInt((int) crc.getValue());
    }
}
