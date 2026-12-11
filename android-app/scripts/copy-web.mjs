// 리포 맨 위의 웹앱 파일을 android-app/www 로 옮긴다 (Capacitor 가 이 폴더를 앱 안에 넣는다).
// 웹앱을 고치면 따로 할 일 없이 다음 빌드에 그대로 들어간다.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = dirname(dirname(fileURLToPath(import.meta.url)));
const root = dirname(app);
const out = join(app, 'www');
const FILES = ['index.html', 'styles.css', 'manifest.webmanifest', 'js', 'icons'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of FILES) {
  const src = join(root, f);
  if (!existsSync(src)) throw new Error(`웹앱 파일이 없어요: ${f}`);
  cpSync(src, join(out, f), { recursive: true });
}
console.log(`웹앱 파일을 ${out} 에 옮겼어요: ${FILES.join(', ')}`);
