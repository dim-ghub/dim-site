#!/usr/bin/env bash
# One-time setup for the dim.contact worker: log in to Cloudflare, make the message store, deploy, set secrets.
# Run it from anywhere: bash worker/setup.sh   (you type every password and token yourself; nothing is saved in the repo)
set -euo pipefail
cd "$(dirname "$0")"
W="npx --yes wrangler@4"

$W whoami 2>/dev/null | grep -q "associated with" || $W login

if grep -q REPLACE_ME wrangler.toml; then
  echo "Creating the message store (KV namespace)..."
  out=$($W kv namespace create KV 2>&1); echo "$out"
  id=$(echo "$out" | grep -oE '[0-9a-f]{32}' | head -1)
  [ -n "$id" ] || { echo "Couldn't read the namespace id above; paste it into wrangler.toml in place of REPLACE_ME"; exit 1; }
  sed -i.bak "s/REPLACE_ME/$id/" wrangler.toml && rm -f wrangler.toml.bak
fi

read -rp "GoatCounter code (the NAME in NAME.goatcounter.com, blank to skip): " gc
[ -n "$gc" ] && sed -i.bak "s/^GC_SITE = .*/GC_SITE = \"$gc\"/" wrangler.toml && rm -f wrangler.toml.bak

echo "Deploying..."
dep=$($W deploy 2>&1); echo "$dep"
url=$(echo "$dep" | grep -oE 'https://[a-z0-9.-]+\.workers\.dev' | head -1)

echo
echo "ADMIN_TOKEN is the password for dim.contact/admin. Use a long one."
$W secret put ADMIN_TOKEN
echo
echo "GH_TOKEN: a fine-grained GitHub token limited to dim-ghub/dim-site, with Contents: Read and write."
echo "Make one at https://github.com/settings/personal-access-tokens/new"
$W secret put GH_TOKEN
if [ -n "$gc" ]; then
  echo
  echo "GC_TOKEN: a GoatCounter API token with 'Read statistics' (https://$gc.goatcounter.com/user/api)"
  $W secret put GC_TOKEN
fi

# point the site at the worker
python3 - "$url" "$gc" <<'EOF'
import json, sys
url, gc = sys.argv[1], sys.argv[2]
p = '../site.json'; s = json.load(open(p, encoding='utf-8'))
if url: s['services']['api'] = url
if gc: s['services']['goatcounter'] = gc
open(p, 'w', encoding='utf-8').write(json.dumps(s, indent=2, ensure_ascii=False) + '\n')
EOF
echo
echo "Done. Worker: ${url:-see the deploy output above}. site.json now points at it; commit and push to go live."
