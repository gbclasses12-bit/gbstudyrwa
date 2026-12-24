import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const WORKER_SRC = path.join(ROOT, 'cloudflare', '_worker.js');
const EXPORT_DIR = path.join(ROOT, '.cf-export');
const ZIP_OUT = path.join(EXPORT_DIR, 'gbstudy-cloudflare-pages.zip');

// Exclude temporary user prompt screenshots from the production deployment ZIP
const EXCLUDED_FILES = new Set([
  'assets/aistudio/image_633d2d3a.png',
  'assets/aistudio/image_6d398dc2.png',
  'assets/aistudio/image_70ee7a66.png',
  'assets/aistudio/image_8873cf7a.png',
  'assets/aistudio/image_d00617a2.png',
]);

function buildCloudflareZip() {
  execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' });

  if (!fs.existsSync(DIST_DIR)) {
    throw new Error('dist directory not found after build');
  }
  if (!fs.existsSync(WORKER_SRC)) {
    throw new Error('cloudflare/_worker.js not found');
  }

  fs.copyFileSync(WORKER_SRC, path.join(DIST_DIR, '_worker.js'));
  fs.mkdirSync(EXPORT_DIR, { recursive: true });
  if (fs.existsSync(ZIP_OUT)) {
    fs.unlinkSync(ZIP_OUT);
  }

  const pyScript = `
import os, sys, zipfile

dist_dir = sys.argv[1]
zip_out = sys.argv[2]
excluded = set(sys.argv[3].split('|')) if len(sys.argv) > 3 and sys.argv[3] else set()

count = 0
with zipfile.ZipFile(zip_out, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for root, dirs, files in os.walk(dist_dir):
        dirs.sort()
        files.sort()
        for fname in files:
            full = os.path.join(root, fname)
            rel = os.path.relpath(full, dist_dir).replace(os.sep, '/')
            if rel in excluded:
                continue
            zf.write(full, rel)
            count += 1
print(f"Packed {count} files into {zip_out}")
`;

  execFileSync(
    'python3',
    ['-c', pyScript, DIST_DIR, ZIP_OUT, Array.from(EXCLUDED_FILES).join('|')],
    { cwd: ROOT, stdio: 'inherit' }
  );
}

buildCloudflareZip();
