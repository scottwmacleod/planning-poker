#!/usr/bin/env bash
set -euo pipefail

dist=$1
before='{}'
[ -f .sm-size/size.json ] && before=$(cat .sm-size/size.json)

now=$(DIST=$dist node --input-type=module <<'JS'
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const out = { js: 0, css: 0 };
for (const f of walk(process.env.DIST)) {
  const group = /\.(m?js)$/.test(f) ? "js" : /\.css$/.test(f) ? "css" : null;
  if (group) out[group] += gzipSync(readFileSync(f), { level: 9 }).length;
}
console.log(JSON.stringify(out));
JS
)
mkdir -p .sm-size
echo "$now" | tee .sm-size/size.json

report=$(jq -rn --argjson now "$now" --argjson was "$before" --argjson css "$CSS_KB" --argjson jsg "$JS_GROWTH_KB" '
  def kb: . / 1024 * 10 | round / 10;
  def change(g): if $was[g] then (($now[g] - $was[g]) | kb) else null end;
  def signed: if . > 0 then "+\(.)" else tostring end;
  def row(g; limit; ok):
    "| \(g | ascii_upcase) | \(if $was[g] then ($was[g] | kb | tostring) + " kB" else "–" end) | \($now[g] | kb) kB | \(change(g) | if . == null then "–" else (signed + " kB") end) | \(limit) | \(if ok then "✓" else "✗ over" end) |";
  "<!-- sm-size -->\n### Bundle size (gzipped)\n\n| Group | Before (main) | After | Change | Limit | |\n| --- | --- | --- | --- | --- | --- |\n\(row("js"; "+\($jsg) kB over main"; change("js") == null or change("js") <= $jsg))\n\(row("css"; "\($css) kB"; ($now.css | kb) <= $css))"')
echo "$report" | tee -a "$GITHUB_STEP_SUMMARY"

if [ -n "${PR:-}" ]; then
  id=$(gh api --paginate "repos/$GITHUB_REPOSITORY/issues/$PR/comments" \
    --jq '[.[] | select(.user.login == "github-actions[bot]" and (.body | startswith("<!-- sm-size -->")))][0].id // empty' | head -n 1) || id=""
  if [ -n "$id" ]; then
    gh api -X PATCH "repos/$GITHUB_REPOSITORY/issues/comments/$id" -f body="$report" > /dev/null || echo "::warning::couldn't update the size comment"
  else
    gh api "repos/$GITHUB_REPOSITORY/issues/$PR/comments" -f body="$report" > /dev/null || echo "::warning::couldn't post the size comment (needs pull-requests: write)"
  fi
fi

fail=0
css=$(jq -n --argjson now "$now" '$now.css / 1024 * 10 | round / 10')
if awk "BEGIN{exit !($css > $CSS_KB)}"; then
  echo "::error title=Bundle over budget::Gzipped CSS is ${css} kB, over its ${CSS_KB} kB limit."
  fail=1
fi
grew=$(jq -n --argjson now "$now" --argjson was "$before" 'if $was.js then ($now.js - $was.js) / 1024 * 10 | round / 10 else 0 end')
if awk "BEGIN{exit !($grew > $JS_GROWTH_KB)}"; then
  echo "::error title=Bundle grew too much::Gzipped JS grew ${grew} kB over main, more than the ${JS_GROWTH_KB} kB allowed."
  fail=1
fi
exit $fail
