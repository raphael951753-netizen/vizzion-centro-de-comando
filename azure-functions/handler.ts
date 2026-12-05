const port = Number(Deno.env.get("FUNCTIONS_CUSTOMHANDLER_PORT") || 8080);
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
};

Deno.serve({ port }, (request) => {
  const { pathname } = new URL(request.url);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method === "GET" && pathname.endsWith("/health")) {
    return new Response(JSON.stringify({
      ok: true,
      runtime: "deno-custom-handler",
      authorizationHeaderReceived: request.headers.has("authorization"),
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
    });
  }

  return new Response(JSON.stringify({ error: "Rota não encontrada." }), {
    status: 404,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
});
