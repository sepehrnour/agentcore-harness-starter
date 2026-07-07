set windows-shell := ["powershell.exe", "-NoLogo", "-Command"]

# Run every unit test suite (proxy, web, infra)
test: test-proxy test-web test-infra

test-proxy:
    cd proxy; npm test

test-web:
    cd web; npm test -- --run

test-infra:
    cd infra; npm test

# Synthesize all stacks (never deploys) — exactly 3: harness, edge, observability
synth:
    cd infra; npx cdk synth --all --quiet

# Local dev: chat UI only (the managed loop runs in AWS, not locally).
# Point VITE_API_BASE (web/.env) at the deployed proxy Function URL.
dev-web:
    cd web; npm run dev
