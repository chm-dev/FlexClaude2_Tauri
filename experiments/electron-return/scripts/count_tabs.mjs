// Count tabs in a FlexTerm config.json by component/helpText/filePath.
import fs from 'node:fs';
const file = process.argv[2];
const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
const layout = doc.layout?.layout ?? doc.layout;
const out = { total: 0, byComponent: {}, editors: [], alpha: 0 };
function walk(n) {
  if (!n) return;
  if (n.type === 'tab') {
    out.total++;
    out.byComponent[n.component] = (out.byComponent[n.component] || 0) + 1;
    if (n.component === 'editor') {
      out.editors.push({ id: n.id, name: n.name, helpText: n.helpText ?? null, filePath: n.config?.filePath ?? null });
      if (n.config?.filePath === '/tmp/flexterm-dnd-test/alpha.txt') out.alpha++;
    }
  }
  for (const c of n.children || []) walk(c);
}
walk(layout);
console.log(JSON.stringify(out));
