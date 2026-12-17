# 星瀑峡谷美术

内置 imagegen 生成了角色头像及技能、装备图集，原始图片保存在 [src/atlas.png](src/atlas.png)。游戏用 CSS 和 Canvas 按格读取。生成提示词如下。

Create one SQUARE 1:1 game texture atlas. Exactly 16 distinct full-bleed square digital paintings arranged edge-to-edge as a strict 4 column by 4 row grid. Every cell occupies exactly 25% of image width and height. Absolutely no margins, gutters, frames, borders, lettering, numerals, labels or watermarks. All artwork is original. Beautiful premium mobile fantasy action RPG ability icon art. Vivid saturated luminous high contrast painterly splash art, bright silhouette, elegant chiseled volume, dark corners, pinprick magical energy sparks, nearly black jewel tone backgrounds with glowing rim light. Center each subject in its square with bold readable simple silhouette that works cropped to a circle and at very small size.
ROW ONE, four different hero splash portraits, close-ups, faces centered filling squares, expressive anime realism:
1 handsome young adult man swordsman with windswept silver-white hair, ice blue intense eyes, royal blue scarf, gold trim navy armor, cyan rim light, looking right.
2 woman elf archer with long teal hair and gold headpiece, emerald green backdrop.
3 beautiful woman wizard with violet hair and moon silver tiara, amethyst magic background.
4 ominous black horned full-face helmet with scarlet glowing visor, red energy.
ROW TWO, four action skill icons:
1 a large sweeping curved crescent white blade wave of ice blue and cyan slashing diagonally to upper right against deep midnight blue.
2 stylized silver warrior silhouette dashing to upper right with brilliant emerald turquoise speed trails.
3 glowing golden kite shield radiating brilliant yellow sunburst.
4 huge white-violet lightning striking down into a broken circular purple storm vortex with shards rising.
ROW THREE, four icons:
1 single gleaming large silver broadsword with ornate gold crossguard pointing to upper right, radiant ice-blue edge against blue burst background. This is the basic attack.
2 brilliant cyan upward teleport beam and glowing concentric blue magic runes on ground.
3 fiery red-orange enemy archer woman face red hair in profile looking left.
4 a sinister female sorceress face with pink hair and red gemstone crown.
ROW FOUR, four equipment icons:
1 crimson magic sword diagonal on dark red field.
2 enchanted winged leather boot on dark teal field.
3 blue steel knight breastplate with golden rim on cobalt.
4 single ruby crystal glowing blood red on a dark crimson background.
Make it an EXACT 4x4 atlas of seamless abutting squares as specified. No overarching design, no lettering.

## 远程英雄与装备

内置 imagegen 生成的第二张图集在 [src/skills.png](src/skills.png)。游戏打包时使用 [src/atlas.webp](src/atlas.webp) 和 [src/skills.webp](src/skills.webp) 两份 WebP 版本。第二次生成提示词如下。

Create a single landscape 4:3 aspect ratio texture atlas of 12 different original fantasy action ability game icon paintings. The whole canvas is a perfect strict grid of four columns and three rows, 4x3. Each icon is a full-bleed square, exactly 25% of image width and one third of image height, touching its neighbors. NO border lines, lettering, numerals, gaps, margins, frames or labels. Consistent premium MOBA fantasy art, dynamic saturated dramatic light, iconic subjects, dark jewel tone backgrounds, bright sharp sparks, punchy painterly digital rendering, chiseled volume, sculptural gold trim with bright highlights, readable silhouette at small size. Each spell is centered for cropping to a circle.
TOP ROW of 4 squares, the emerald ranger skills:
1. Gleaming white-gold magical arrowhead streaking diagonally toward upper right with a brilliant mint green light trail in a forest green explosion.
2. Agile female archer silhouette in glowing turquoise acrobatic dodge leap toward upper right in a violently curving teal energy swirl on navy.
3. Three bright magical fresh green leaves circling a golden radiant four point star of healing light against a dark green background.
4. Fierce rain of multiple diagonal glowing golden energy arrows falling down from upper left, warm blazing impact on dark orange ground.
MIDDLE ROW of 4 squares, the violet sorceress skills:
1. A violet comet resembling a purple flaming orb with bright lavender energy streaks shooting to upper right.
2. Silhouette of a female wizard blinking forward through an indigo warp portal streaking trails of icy blue and violet to the left.
3. Radiant purple faceted prismatic energy bubble shield with white glints surrounding a violet diamond against dark amethyst.
4. Meteor storm, a huge red pink and white blazing magic meteor streaking down from upper right into an explosive purple crater with flying shards.
BOTTOM ROW of 4 squares, equipment:
1. A lavishly detailed massive gold-edged blood-red double bladed battle axe, diagonal on crimson sparks black background.
2. A single blue crystalline electrified blade with gold hilt pointing to top right branching with clear electric bolts against sapphire blue.
3. An ornate shimmering golden emerald hunter longbow with a nocked glowing bright mint arrow pointing top right, green background.
4. A single beautiful wizard staff with a glowing purple orb in ornate gold mounting, staff tilted diagonal on violet explosion background.
Exact grid 4 columns by 3 rows. No typography. Perfect squares.

## 联机大厅

内置 imagegen 生成的大厅背景保存在 [src/lobby.png](src/lobby.png)，运行时使用 [src/lobby.webp](src/lobby.webp)。生成提示词如下。

Create a single ultra-wide landscape 16:9 polished high-budget fantasy action video game loading-screen key art. This is ONLY artwork for the background, no letters, no UI, no logo. A young adult silver white haired male swordsman in blue and gilded navy fantasy armor seen from behind in three quarters profile, windswept cobalt scarf and flowing torn blue cloak, with bright icy cyan radiant greatsword held low, stands on a rocky ledge in lower LEFT foreground gazing toward a majestic golden-hour castle in the mountains. Important composition: full character slightly left of the quarter width mark (x = 21 percent of the entire canvas), head around 41 percent from top, boots near 82 percent from top. The hero is entirely on the far LEFT third. His scarf blows out to left. Cyan sword points from his hand down and to the right, reaching around 40 percent of entire image. Grand monumental vertiginous fantasy kingdom tucked across the canyon, an ancient stone viaduct between soaring rock pillars with glowing cyan crystals and long blue knight banners lining the bridge, waterfalls into sapphire mist far beneath. Flocks of birds as fine details, golden flecks in the air. Layered teal mountain ranges, dark pine trees on the cliffs with tufts of grass, radiant streaks in sky, bright cream sunset light breaks through at distant valley near 40 percent width. The upper LEFT over the character should be deep rich teal and midnight blue with dark clouds, suitable negative space for added title. Darken on the far right with shadowed forest cliff. Beautiful painterly semi-realism, fantasy concept art, cinematic rim lighting, saturated deep sapphire blue, brilliant cyan, turquoise and gold, dramatic sweeping shapes, highly crafted detail. No typography or frame of any kind.
