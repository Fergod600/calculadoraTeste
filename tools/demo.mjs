#!/usr/bin/env node
// Demonstração pela internet: abre o simulador desta máquina para outra pessoa, por um link provisório
// da Cloudflare (https://….trycloudflare.com), com usuário e senha.
//
// Uso:
//   node tools/demo.mjs ligar      sobe o sistema e o túnel, espera o link e grava a mensagem para enviar
//   node tools/demo.mjs desligar   derruba só o link; o simulador continua no ar em http://localhost:8000
//   node tools/demo.mjs senha      cria uma senha nova (a antiga deixa de valer na hora)
//
// A senha e a mensagem ficam em docker/acesso/, que o git ignora. O script nunca mostra a senha na tela.
// O link muda a cada "ligar": mande o link novo sempre que religar.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const PASTA = join(RAIZ, 'docker', 'acesso');
const HTPASSWD = join(PASTA, '.htpasswd');
const SENHA = join(PASTA, 'senha.txt');
const MENSAGEM = join(PASTA, 'mensagem.txt');
const USUARIO = 'conser';

const DOCKER = (() => {
  const win = 'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe';
  try { execFileSync('docker', ['--version'], { stdio: 'ignore' }); return 'docker'; } catch { return existsSync(win) ? win : 'docker'; }
})();
const compose = (lista) => execFileSync(DOCKER, ['compose', '--profile', 'demo', ...lista], { cwd: RAIZ, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const falhar = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/** Senha fácil de ditar: sem letras e números que se confundem (0/O, 1/l/I). */
function gerarSenha() {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 14; i++) s += letras[randomInt(letras.length)];
  return s;
}

/** Formato {SSHA} (SHA-1 com sal), que o auth_basic do nginx aceita. */
function linhaHtpasswd(usuario, senha) {
  const sal = randomBytes(8);
  const hash = createHash('sha1').update(senha).update(sal).digest();
  return `${usuario}:{SSHA}${Buffer.concat([hash, sal]).toString('base64')}\n`;
}

function criarSenha() {
  mkdirSync(PASTA, { recursive: true });
  const senha = gerarSenha();
  writeFileSync(HTPASSWD, linhaHtpasswd(USUARIO, senha));
  writeFileSync(SENHA, `usuário: ${USUARIO}\nsenha: ${senha}\n`);
  console.log(`✓ senha nova gravada em ${SENHA}`);
  return senha;
}

const lerSenha = () => (readFileSync(SENHA, 'utf8').match(/^senha: (.+)$/m) || [])[1];

async function ligar() {
  try { execFileSync(DOCKER, ['info'], { stdio: 'ignore' }); } catch { falhar('o Docker está desligado. Abra o Docker Desktop, espere ele ficar pronto e rode de novo.'); }
  if (!existsSync(HTPASSWD) || !existsSync(SENHA)) criarSenha();
  const senha = lerSenha();
  if (!senha) falhar(`não achei a senha em ${SENHA}. Rode "node tools/demo.mjs senha".`);

  const desde = new Date().toISOString();
  console.log('… subindo o sistema e o túnel');
  try { compose(['up', '-d']); } catch (e) { falhar(`o docker compose falhou:\n${e.stderr || e.message}`); }

  let link = '';
  for (let i = 0; i < 60 && !link; i++) {
    await esperar(1000);
    const log = compose(['logs', '--since', desde, 'tunel']);
    link = (log.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/) || [])[0] || '';
  }
  if (!link) falhar('a Cloudflare não devolveu o link em 60 s. Veja "docker compose --profile demo logs tunel".');

  // O link leva alguns segundos para valer. Sem senha tem de pedir login (401); com senha, abrir (200).
  console.log(`… conferindo ${link}`);
  let semSenha = 0, comSenha = 0;
  const auth = `Basic ${Buffer.from(`${USUARIO}:${senha}`).toString('base64')}`;
  for (let i = 0; i < 45 && !(semSenha === 401 && comSenha === 200); i++) {
    try {
      semSenha = (await fetch(link, { redirect: 'manual' })).status;
      comSenha = (await fetch(link, { redirect: 'manual', headers: { Authorization: auth } })).status;
    } catch { /* o endereço ainda não existe no DNS */ }
    if (!(semSenha === 401 && comSenha === 200)) await esperar(2000);
  }
  if (semSenha !== 401 || comSenha !== 200) {
    falhar(`o link não respondeu como esperado (sem senha: ${semSenha || 'sem resposta'}, com senha: ${comSenha || 'sem resposta'}). ` +
      'Tente "node tools/demo.mjs desligar" e "ligar" de novo.');
  }

  writeFileSync(MENSAGEM, [
    'Olá! Segue o acesso ao Simulador da Reforma Tributária:',
    '',
    `Link: ${link}`,
    `Usuário: ${USUARIO}`,
    `Senha: ${senha}`,
    '',
    'Abra no computador (Chrome ou Edge; no celular a tela não cabe).',
    'Para começar, clique em "Ver um exemplo pronto" e depois em "Calcular".',
    'Os valores de CBS, IBS e Seletivo vêm das calculadoras oficiais da Receita Federal;',
    'os impostos de hoje e a projeção são estimativas.',
    '',
  ].join('\n'));
  console.log(`✓ link no ar (pede senha): ${link}`);
  console.log(`✓ mensagem pronta para enviar, com link, usuário e senha: ${MENSAGEM}`);
  console.log('  Deixe este computador ligado, na tomada e sem suspender enquanto o link estiver em uso.');
  console.log('  O link muda toda vez que você religar: mande o novo.');
}

function desligar() {
  try { compose(['stop', 'tunel']); } catch (e) { falhar(`não consegui parar o túnel:\n${e.stderr || e.message}`); }
  console.log('✓ link desligado. O simulador continua no ar em http://localhost:8000');
}

const comando = process.argv[2];
if (comando === 'ligar') await ligar();
else if (comando === 'desligar') desligar();
else if (comando === 'senha') { criarSenha(); console.log('  A senha antiga deixou de valer. Se o link estiver no ar, mande a senha nova.'); }
else falhar('use: node tools/demo.mjs ligar | desligar | senha');
