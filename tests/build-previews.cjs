// Run with Node and sharp available. Full photos and old thumbnail URLs stay intact.
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

const root = path.resolve(__dirname, '..');
const manifest = path.join(root, 'albums.generated.js');
const hidden = new Set(['_MG_2099.webp', '_MG_2139.webp']);
const covers = [
  ['315A0346.webp', 'Танцовщицы держатся за руки и наклоняются по кругу в репетиционном зале'],
  ['Музыкальный Мир-438.webp', 'Артисты на сцене перед большим золотым солнцем'],
  ['DSC_5728.webp', 'Девочка на коленях тянется руками вверх в розовом свете сцены'],
  ['IMG_20260730_144834_188.webp', 'Танцовщики в белых рубашках раскинули руки на фоне облаков'],
  ['DSC_7018.webp', 'Танцовщица поднимает руку, остальные артисты прячутся за разноцветными листами'],
  ["Зеркальный Мир '24-295.webp", 'Танцовщики в прыжке на фоне голубой снежинки'],
  ['IMG_20260730_145227_339.webp', 'Дети выглядывают из большой картинной рамы'],
  ['Дети Йеманжи.webp', 'Артисты в синих костюмах выстроились в пирамиду на тёмной сцене']
];

const index = n => String(n + 1).padStart(2, '0');
const local = url => path.join(root, decodeURIComponent(url));
const name = photo => path.basename(local(photo.src));

async function build() {
  const source = await fs.readFile(manifest, 'utf8');
  const albums = JSON.parse(source.trim().replace(/^window\.PHOTO_ALBUMS\s*=\s*/, '').replace(/;$/, ''));
  for (const [i, album] of albums.entries()) {
    const dir = 'gallery/previews/' + index(i);
    await fs.mkdir(local(dir), { recursive: true });
    for (const [j, photo] of album.photos.entries()) {
      const image = sharp(local(photo.src));
      const { width, height } = await image.metadata();
      Object.assign(photo, { width, height });
      if (i === 0 && hidden.has(name(photo))) {
        const thumb = await sharp(local(photo.thumb)).metadata();
        photo.srcset = photo.thumb + ' ' + thumb.width + 'w';
        continue;
      }
      const variants = [];
      for (const size of new Set([Math.min(width, 320), Math.min(width, 640)])) {
        const url = dir + '/' + index(j) + '-' + size + '.webp';
        const info = await image.clone().resize({ width: size, withoutEnlargement: true })
          .webp({ quality: 82 }).toFile(local(url));
        variants.push(url + ' ' + info.width + 'w');
      }
      photo.srcset = variants.join(', ');
    }
    const [filename, coverAlt] = covers[i];
    const cover = album.photos.find(photo => name(photo) === filename);
    if (!cover) throw Error('Missing cover for ' + album.title);
    Object.assign(album, {
      cover: cover.thumb,
      coverWidth: cover.width,
      coverHeight: cover.height,
      coverSrcset: cover.srcset,
      coverAlt
    });
  }
  await fs.writeFile(manifest, 'window.PHOTO_ALBUMS=' + JSON.stringify(albums) + ';\n');
}

build().catch(error => { console.error(error); process.exitCode = 1; });
