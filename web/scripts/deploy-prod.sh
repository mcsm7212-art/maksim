#!/usr/bin/env bash
# Production deploy of novafides.pro from a cloud session. The Vercel key is a team key (the API answers
# "User not found" for /v2/user), so the CLI needs the team and project ids up front. The key itself is
# added by the session's network proxy; "proxyinjected" is only a placeholder. Run from anywhere.
set -euo pipefail
cd "$(dirname "$0")/../.."
TEAM=team_zJyGdAmgw3wkTUeU9IbhsmM5
PID=$(curl -s "https://api.vercel.com/v9/projects/novafides?teamId=$TEAM" -H "Authorization: Bearer proxyinjected" | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")
VERCEL_ORG_ID=$TEAM VERCEL_PROJECT_ID=$PID npx -y vercel@65.17.0 deploy --prod --yes --token proxyinjected
