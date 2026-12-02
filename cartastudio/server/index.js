import express from 'express';
import multer from 'multer';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const app = express();
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 3001);
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(['.doc', '.docx', '.docm', '.dot', '.dotx', '.odt', '.rtf']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 1 }
});

function getLibreOfficeCommand() {
  if (process.env.LIBREOFFICE_PATH) return process.env.LIBREOFFICE_PATH;
  if (process.platform === 'win32') {
    const candidates = [
      path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'LibreOffice', 'program', 'soffice.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'LibreOffice', 'program', 'soffice.exe')
    ];
    return candidates.find(candidate => existsSync(candidate)) || 'soffice.exe';
  }
  return 'soffice';
}

function runLibreOffice(inputPath, outputDir, profileDir) {
  return new Promise((resolve, reject) => {
    const args = [
      `-env:UserInstallation=${pathToFileURL(profileDir).href}`,
      '--headless', '--nologo', '--nodefault', '--nolockcheck', '--norestore',
      '--convert-to', 'pdf:writer_pdf_Export', '--outdir', outputDir, inputPath
    ];
    const child = spawn(getLibreOfficeCommand(), args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk.toString(); });
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.on('error', error => reject(error));
    child.on('close', code => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`LibreOffice ha terminato con codice ${code}. ${stderr || stdout}`));
    });
  });
}

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'CartaStudio local converter' }));

app.post('/api/convert', (req, res, next) => {
  const origin = req.get('origin');
  const allowedOrigins = new Set([`http://${HOST}:5173`, `http://${HOST}:${PORT}`]);
  if (origin && !allowedOrigins.has(origin)) return res.status(403).json({ error: 'Origine della richiesta non consentita.' });
  next();
}, upload.single('file'), async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'Nessun file ricevuto.' });
  const originalName = path.basename(file.originalname || 'documento.docx');
  const extension = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    return res.status(415).json({ error: `Formato Word non supportato: ${extension || 'senza estensione'}.` });
  }

  let tempRoot;
  try {
    tempRoot = await mkdtemp(path.join(tmpdir(), 'cartastudio-'));
    const inputDir = path.join(tempRoot, 'in');
    const outputDir = path.join(tempRoot, 'out');
    const profileDir = path.join(tempRoot, 'lo-profile');
    await Promise.all([mkdir(inputDir), mkdir(outputDir), mkdir(profileDir)]);
    const safeStem = `document-${randomUUID()}`;
    const inputPath = path.join(inputDir, `${safeStem}${extension}`);
    await writeFile(inputPath, file.buffer, { flag: 'wx' });

    await runLibreOffice(inputPath, outputDir, profileDir);
    const pdfPath = path.join(outputDir, `${safeStem}.pdf`);
    const pdfBytes = await readFile(pdfPath);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `attachment; filename="${safeStem}.pdf"`);
    res.setHeader('X-Converted-From', encodeURIComponent(originalName));
    return res.send(pdfBytes);
  } catch (error) {
    const message = error?.code === 'ENOENT'
      ? 'LibreOffice non è installato o il comando "soffice" non è disponibile. Installa LibreOffice e riavvia CartaStudio per importare file Word.'
      : `Conversione non riuscita: ${error?.message || 'errore sconosciuto'}`;
    return res.status(422).json({ error: message });
  } finally {
    if (tempRoot) await rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }
});

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(thisDir, '../dist');
app.use(express.static(distDir));
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(distDir, 'index.html'), error => error && next());
});

app.listen(PORT, HOST, () => {
  console.log(`CartaStudio API disponibile su http://${HOST}:${PORT}`);
});
