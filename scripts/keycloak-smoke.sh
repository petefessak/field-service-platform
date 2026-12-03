#!/usr/bin/env bash
# End-to-end check against a running local Keycloak (docker compose up -d keycloak) and API (AUTH_MODE=keycloak).
# Creates a throwaway user, gets a real token, and calls /api/me. Local development only.
set -euo pipefail
KC=${KC:-http://localhost:8080}
API=${API:-http://localhost:3000}
EMAIL=${EMAIL:-smoke.tester@example.test}
PASS=${PASS:-Smoke-Test-Pass-123}

admin_token=$(curl -sf -d client_id=admin-cli -d username=admin -d password=admin -d grant_type=password \
  "$KC/realms/master/protocol/openid-connect/token" | python3 -c 'import json,sys;print(json.load(sys.stdin)["access_token"])')
auth=(-H "Authorization: Bearer $admin_token" -H 'Content-Type: application/json')

# Throwaway user with a verified email.
curl -s -o /dev/null "${auth[@]}" -X POST "$KC/admin/realms/staff/users" \
  -d "{\"username\":\"$EMAIL\",\"email\":\"$EMAIL\",\"emailVerified\":true,\"enabled\":true,\"firstName\":\"Smoke\",\"lastName\":\"Tester\",\"credentials\":[{\"type\":\"password\",\"value\":\"$PASS\",\"temporary\":false}]}"

# A temporary password-grant client just for this script (the real clients only allow browser sign-in).
curl -s -o /dev/null "${auth[@]}" -X POST "$KC/admin/realms/staff/clients" -d '{
  "clientId":"smoke-cli","publicClient":true,"directAccessGrantsEnabled":true,"standardFlowEnabled":false,
  "protocolMappers":[{"name":"aud","protocol":"openid-connect","protocolMapper":"oidc-audience-mapper",
    "config":{"included.client.audience":"platform-api","access.token.claim":"true"}}]}'

token=$(curl -sf -d client_id=smoke-cli -d username="$EMAIL" -d password="$PASS" -d grant_type=password -d scope=openid \
  "$KC/realms/staff/protocol/openid-connect/token" | python3 -c 'import json,sys;print(json.load(sys.stdin)["access_token"])')

echo "GET /api/me:"
curl -s -w '\nHTTP %{http_code}\n' -H "Authorization: Bearer $token" "$API/api/me"

# Clean up the temporary client.
cid=$(curl -sf "${auth[@]}" "$KC/admin/realms/staff/clients?clientId=smoke-cli" | python3 -c 'import json,sys;print(json.load(sys.stdin)[0]["id"])')
curl -s -o /dev/null "${auth[@]}" -X DELETE "$KC/admin/realms/staff/clients/$cid"
