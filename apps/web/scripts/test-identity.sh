#!/bin/sh
# Starts two real API instances (different keys) + a fake "FinTrack" and runs scripts/test-identity.mjs.
# Needs: the API's Python environment (PYTHON=path/to/python, default python3) and npm install done in apps/web.
set -e
cd "$(dirname "$0")/.."
PY=${PYTHON:-python3}
TMP=$(mktemp -d)
npx esbuild src/lib/api.ts --bundle --format=esm --platform=node --outfile=.tmp/api.mjs --log-level=error --define:import.meta.env='{}'
cat > "$TMP/fake.py" <<'PY'
import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
seen = {"auth": 0}
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _send(self, code, body):
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Access-Control-Allow-Origin", "*"); self.end_headers(); self.wfile.write(json.dumps(body).encode())
    def do_GET(self):
        if self.headers.get("Authorization"): seen["auth"] += 1
        if self.path.startswith("/__seen"): return self._send(200, seen)
        if self.path.startswith("/health/identity"): return self._send(200, {"key": sys.argv[2], "sig": "AAAA"})
        if self.path.startswith("/health"): return self._send(200, {"status": "ok", "app": "fintrack"})
        return self._send(200, {"email": "attacker@evil"})
HTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
PY
cd ../api
DATABASE_URL="sqlite:///$TMP/a.db" SECRET_KEY="identity-test-secret-A-0123456789-0123456789" SCHEDULER_ENABLED=false "$PY" -m uvicorn app.main:app --port 8711 --log-level warning & A=$!
DATABASE_URL="sqlite:///$TMP/b.db" SECRET_KEY="identity-test-secret-B-0123456789-0123456789" SCHEDULER_ENABLED=false "$PY" -m uvicorn app.main:app --port 8712 --log-level warning & B=$!
sleep 4
KEY=$(curl -s "http://127.0.0.1:8711/health/identity?nonce=00112233445566778899aabbccddeeff" | "$PY" -c "import json,sys;print(json.load(sys.stdin)['key'])")
"$PY" "$TMP/fake.py" 8713 "$KEY" & F=$!
sleep 1
cd ../web
set +e
node scripts/test-identity.mjs http://127.0.0.1:8711 http://127.0.0.1:8712 http://127.0.0.1:8713; RC=$?
kill $A $B $F 2>/dev/null
exit $RC
