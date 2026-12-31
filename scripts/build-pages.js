// Dựng bản tĩnh chơi một mình cho GitHub Pages: node scripts/build-pages.js [thư mục, mặc định dist]
// ONLINE_URL (không bắt buộc): địa chỉ server chơi nhiều người, ví dụ https://ve.example
// Pages đặt trang dưới /<tên repo>/, nên mọi đường dẫn gốc trong web/ được đổi thành tương đối.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const root = join(import.meta.dirname, '..');

export function buildPages(out, online = '') {
  if (online && (!/^https?:/.test(online) || new URL(online).origin !== online)) {
    throw new Error(`ONLINE_URL phải có dạng https://ten-mien, không có đường dẫn: ${online}`);
  }
  if (existsSync(out) && readdirSync(out).length && !existsSync(join(out, 'net.js'))) {
    throw new Error(`${out} đang chứa thứ khác, không ghi đè`);
  }
  mkdirSync(join(out, 'data'), { recursive: true });
  cpSync(join(root, 'web'), out, { recursive: true, filter: (f) => !f.endsWith('dev-draw.html') });
  cpSync(join(root, 'shared'), join(out, 'shared'), { recursive: true });
  for (const name of ['room.js', 'party.js']) cpSync(join(root, 'server', name), join(out, name));
  cpSync(join(root, 'pages/net.js'), join(out, 'net.js'));
  for (const name of ['prompts.json', 'seed-halves.json']) cpSync(join(root, 'data', name), join(out, 'data', name));

  const edit = (file, change) => writeFileSync(join(out, file), change(readFileSync(join(out, file), 'utf8')));
  edit('index.html', (s) => s.replace(/(href|src)="\//g, '$1="./'));
  for (const file of readdirSync(out).filter((f) => extname(f) === '.js')) {
    edit(file, (s) => s.replaceAll("'../shared/", "'./shared/").replaceAll("'../server/", "'./"));
  }
  edit('net.js', (s) => s.replace("ONLINE = ''", `ONLINE = '${online}'`));
  edit('theme.js', (s) => s.replace('href="/themes/', 'href="./themes/'));
  // Hide farm mode radio when SOLO && !ONLINE (GitHub Pages static build)
  edit('index.html', (s) => {
    const script = '</script>\n<script>\ndocument.addEventListener("DOMContentLoaded",function(){\n  var farm=document.querySelector(\'input[value="farm"]\');\n  if(farm&&!window.ONLINE&&window.SOLO){\n    farm.closest("label").hidden=true;\n  }\n});\n</script><script type="module">';
    return s.replace('</script>\n<script type="module"', script);
  });
  for (const file of readdirSync(join(out, 'themes'))) {
    edit(join('themes', file), (s) => s.replace(/url\((["']?)\/assets\//g, 'url($1../assets/'));
  }
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const out = resolve(process.argv[2] ?? 'dist');
  buildPages(out, process.env.ONLINE_URL);
  console.log(`Đã dựng ${out}`);
}
