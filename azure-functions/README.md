# Azure Functions local prototype

This is a local-only HTTP smoke test for the Azure Functions custom-handler runtime with Deno. It does not contain the Vizzion API, connect to Supabase or Azure services, or access production data.

The test endpoint is `GET /api/vizzion-api/health`. The catch-all route, authorization-header forwarding, and CORS preflight are included to validate the HTTP shape needed by the extension. The endpoint reports only whether an authorization header was received, never its value.

## Run locally

Open a new PowerShell terminal after installing Deno and Azure Functions Core Tools, then run from the repository root:

```powershell
$env:FUNCTIONS_WORKER_RUNTIME = 'custom'
func host start --script-root .\azure-functions --port 7071
```

In another terminal, call `http://localhost:7071/api/vizzion-api/health`. No Azure resources are deployed by this test.

## Build a Linux x64 smoke-test package

From the repository root, run:

```powershell
python .\azure-functions\package.py
```

The script type-checks the handler, cross-compiles it with Deno for `x86_64-unknown-linux-gnu`, and creates `azure-functions\dist\vizzion-functions-linux.zip`. The ZIP contains the Linux executable bit and the Functions metadata. If Deno is not on `PATH`, set `DENO_BIN` to its executable path before running the script.

This package still contains only the local health-check prototype. It is not the Vizzion API, and it has not been run or deployed on Azure Linux. Building it does not create Azure resources or access production data.
