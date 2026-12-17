# 星瀑峡谷

**[打开星瀑峡谷](https://junchen19.github.io/lol/)　·　[本机局域网大厅](http://127.0.0.1:4173/)**

这款原创单路 MOBA 支持浏览器开服、局域网联机和单人练习。蓝方从左下向右上推进，红方向左下推进。依次拆掉对方的外塔、内塔和星核即可获胜。

## 用安卓手机开本地服

1. 用安卓手机打开 [主机页面](https://junchen19.github.io/lol/#home)，点「下载安卓主机 APK」，或[直接下载安卓主机](https://junchen19.github.io/lol/starvale-server.apk)。只有开服的手机需要安装，最低支持 Android 8.0。
2. 停车后，开服手机和参战手机都连接车载 Wi-Fi。在「星瀑峡谷主机」里点「开启主机」，等屏幕显示本地网址和二维码。
3. 朋友用手机系统浏览器扫码，或打开应用显示的 `http://手机局域网地址:4173/`。浏览器直接进入同一个大厅，不需要账号和主机码。使用主机的玩家也可以点「复制网址」，在本机浏览器打开。
4. 保持应用运行。安卓前台服务负责对局计算，游戏页面、房间和战场数据都通过 Wi-Fi 直接传输，无需连接公网配对服务。结束后点「关闭主机」释放资源。更换 Wi-Fi 后请重新开服并扫码。

局域网开服要求热点允许设备之间互访。若在开服手机上能访问，其他手机却打不开，可尝试允许互访的其他 Wi-Fi。参战浏览器需要支持 WebGL 2。安卓主机只提供本地服务，使用应用显示的局域网地址加入。下方的 GitHub Pages 自动发现功能用于浏览器主机。

## 在车机浏览器上开启 Server

1. 在车机浏览器打开 [junchen19.github.io/lol/](https://junchen19.github.io/lol/)，点「Server · 创建主机」。主机不占玩家席位。
2. 手机连接同一 Wi-Fi，直接打开[游戏首页](https://junchen19.github.io/lol/)，发现主机就会自动进入大厅。先打开的手机会自动重试。没有找到时，请扫车机上的二维码直接加入。主动点「返回首页」会暂停自动加入。
3. 保持车机页面在前台。它负责房间管理、机器人、伤害计算和对局同步，能显示在线人数、房间数和对局数。关闭、刷新或系统回收页面都会清空本次主机的房间。
4. 网页加载和建立连接需要互联网。游戏通过 [PeerJS](https://peerjs.com/client/faq) 配对，使用 WebRTC 数据通道交换游戏数据。浏览器无法读取 Wi-Fi 名称，自动发现用网络出口和网站地址的摘要缩小查找范围，再尝试局域网直连。网络出口不同或设备互访受限时可能无法自动发现。二维码保留定向邀请，仅分享给一起玩的朋友。

## 进入房间

![联机大厅](大厅预览.jpg)

1. 系统分配临时昵称，无需登录。点大厅右上角可以改名。创建房间后，其他人可从列表点「加入」，也能通过房间内「邀请好友」的专属二维码或链接直接加入。
2. 点空位可换队，点击英雄直接选用。同队可选重复英雄。房主可逐个添加、删除机器人，点机器人头像为其选择英雄，或一键补满。双方至少各有一人或机器人，每队最多三人。房主点「开始对战」后倒计时 3 秒。
3. 对战时打开菜单、装备商店或查看战绩不会暂停。断线后机器人暂时代打，同一浏览器标签页在 20 秒内重新连接可继续操控。主动离开会放弃席位。房主离开后自动交给其他玩家。结算时可返回房间组下一局。

## 在电脑上开启局域网大厅

这种方式适合没有互联网但允许局域网设备互访的场景。

1. 在 Mac 上双击 [手机试玩.command](手机试玩.command)，或在项目目录运行 `npm start`。首次从源码安装请先运行 `npm ci` 和 `npm run build`，开发环境使用 Node.js 22.22。
2. 电脑访问 [本机大厅](http://127.0.0.1:4173/)。手机或其他电脑连接同一 Wi-Fi，扫描终端、项目目录中 `手机扫码.png` 或大厅内的二维码。若默认端口被占用，请以终端显示的地址为准。推荐手机横屏。

对战期间保持服务器运行。房间只在内存中保存，重启服务器会结束对局并清空房间。运行服务的终端按 Control + C 可关闭。若手机连不上，检查两台设备是否处于同一网络并允许互访，或检查电脑是否允许 Node.js 接收入站连接。更换 Wi-Fi 后重启服务器并重新扫码。

## 单人练习

在首页或大厅点「单人练习」，或用支持 WebGL 2 的浏览器直接打开 [dist/index.html](dist/index.html)。离线 HTML 含全部游戏资源。单独打开文件时，直接进入单人战场。

开战前点底部头像选英雄，初始 300 金币可在左上角购买破锋剑。第一次移动、普攻、放技能或回城时开始计时。单人练习中打开商店或查看战绩会暂停对局。

![星瀑峡谷实机画面](战场预览.jpg)

## 怎么玩

防御塔优先攻击小兵，没有己方兵线掩护时，攻击建筑的效果很弱。脱战可缓慢恢复，回城需要连续 3 秒保持静止且不受伤。绿色血条标记自己，蓝色是队友，红色是敌人。

| 操作 | 触屏 | 键盘与鼠标 |
| --- | --- | --- |
| 移动 | 左下摇杆或点地面 | WASD、方向键或点地面 |
| 普攻 | 按住右下大按钮 | 按住空格 |
| 追击指定目标 | 点敌方单位 | 左键或右键点敌方单位 |
| 技能 | 点按自动瞄准，拖动定向，滑到取消区放弃 | Q、Shift、E、R 或数字 1–4，亦可用鼠标拖动图标 |
| 回城 | 蓝色传送圈 | B |
| 商店 | 左上金币 | P |
| 观察远处 | 按住小地图 | 按住小地图 |
| 战绩 | 顶部比分 | Tab |
| 操作说明及暂停 | 右上暂停按钮 | Esc 或 H |
| 音效、全屏 | 右上角按钮 | M、F |

- **凌霄** 是近战剑士。以剑气消耗敌人，用突进追击，开盾承受伤害。天雷风暴能减速一片区域的敌人。
- **风铃** 是远程射手。穿透箭适合清兵，翻滚能拉开距离，治疗提高续航。把箭雨放在聚集的敌人身上。
- **星语** 是法师。用星火和陨星控制路口，留闪现躲避近战追击。闪现的落点也会造成伤害。

## 开发与验证

开发环境使用 Node.js 22.22 和 npm。安装依赖用 `npm ci`，浏览器主机调试用 `npm run dev`。执行 `npm test` 可检查单人和多人对局、房间权限、重连及机器人接管。执行 `npm run build` 做 TypeScript 检查并生成单文件离线版。本机 Node 服务启动时读取该文件，更新后需要重启服务。安装 Chrome 并联网后，运行 `npm run test:server` 可对构建结果做浏览器联机测试，包括二维码、房间和重连。

- [serve.mjs](serve.mjs) 将本机和局域网请求交给同一个大厅。[server/rooms.mjs](server/rooms.mjs) 处理 WebSocket 连接。
- [src/portal.ts](src/portal.ts) 提供网页版入口和主机管理界面。[src/peer.ts](src/peer.ts) 提供 WebRTC 连接、心跳和重连。[src/host.ts](src/host.ts) 供两种主机共用，管理房间、以 60 Hz 运行对战模拟并推送战场快照。
- [src/lobby.ts](src/lobby.ts) 管理免登录大厅和组队流程。[src/remote.ts](src/remote.ts) 发送操作并插值显示战场位置。[src/wire.ts](src/wire.ts) 定义传输格式。
- [src/sim.ts](src/sim.ts) 管理战斗、属性、技能和电脑对手，逻辑与画面解耦。
- [src/terrain.ts](src/terrain.ts)、[src/structures.ts](src/structures.ts)、[src/actors.ts](src/actors.ts) 使用 Three.js 绘制地形、建筑和角色。
- [src/main.ts](src/main.ts)、[src/hud.ts](src/hud.ts)、[src/fx.ts](src/fx.ts) 管理操作、界面和技能表现。音效由 Web Audio 实时合成。
- [ART.md](ART.md) 记录了内置 imagegen 生成的头像和技能装备图集及提示词。


## 构建安卓主机

使用 JDK 17、Android SDK Platform 35 和 Build Tools 35.0.0，设置 `JAVA_HOME`、`ANDROID_HOME`。如有需要可用 `ANDROID_BUILD_TOOLS` 指向实际工具目录。运行 `npm ci` 后执行 `npm run apk`。脚本校验第三方依赖的 SHA-256，生成签名 APK 到 `android/release/starvale-server.apk` 和 `dist/starvale-server.apk`。首次构建在本机用户目录下的 `.local/share/starvale/signing` 创建签名材料，可用 `STARVALE_KEYS` 指定专用目录。升级安装需要沿用原签名，妥善备份并保持私密。

- [MainActivity.java](android/src/com/starvale/host/MainActivity.java) 提供启停、二维码、网址和实时状态。
- [ServerService.java](android/src/com/starvale/host/ServerService.java) 在独立线程中运行 QuickJS 和[主机逻辑](src/android-host.ts)，[LanServer.java](android/src/com/starvale/host/LanServer.java) 处理局域网 HTTP 和 WebSocket。

## 发布

开发入口为 `client/index.html`。根目录的 `index.html` 将旧版游戏地址引向 [/lol/](https://junchen19.github.io/lol/)。更新游戏时，先运行测试和构建，将源码及 `dist/index.html` 一同提交到 `mobile_lol`。将构建好的 `index.html` 和 `starvale-server.apk` 一起发布到 `JunChen19/junchen19.github.io` 的 `lol/` 目录，保留站点其他目录。
