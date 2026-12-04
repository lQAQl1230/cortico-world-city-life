const fs = require('node:fs');
const esb = require(process.env.COOPANION_ESBUILD);
const files = process.argv.slice(2);
let bad = 0;
for (const f of files) {
  try {
    esb.transformSync(fs.readFileSync(f, 'utf8'), { loader: 'ts' });
    console.log('语法 OK  ', f);
  } catch (e) {
    bad++;
    console.error('语法 FAIL', f, e.message.split('\n')[0]);
  }
}
process.exit(bad ? 1 : 0);