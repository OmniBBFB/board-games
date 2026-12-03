import {fileURLToPath} from 'node:url';
import {openStore} from './store.mjs';

function issue(args) {
  const isNew = args.length === 1 && args[0] === '--new';
  const existing = args.length === 2 && args[0] === '--user' && /^[a-zA-Z0-9_]{3,32}$/.test(args[1]);
  if (!isNew && !existing) throw new Error('用法：node server/issue-link.mjs --new 或 --user <账号>');
  const url = new URL('/invite', process.env.PUBLIC_URL || 'http://127.0.0.1:' + (process.env.PORT || 4173));
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('PUBLIC_URL 需要是 HTTP(S) 地址。');
  const filename = process.env.DATABASE_PATH || fileURLToPath(new URL('../data/acquire.sqlite', import.meta.url));
  const store = openStore(filename);
  try {
    url.hash = store.issuePersonalLink(existing ? args[1] : null);
    console.log(url.href);
  } finally {
    store.close();
  }
}

try {
  issue(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
