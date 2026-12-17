// Mantém o projeto gratuito do Supabase acordado.
// O plano gratuito pausa o projeto depois de alguns dias sem uso; o cron
// em vercel.json chama esta rota uma vez por dia para gerar atividade.
const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  "https://jnilohvpfoammbcaszqi.supabase.co";
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || "";

export default async function handler(req, res) {
  if (!SUPABASE_ANON_KEY) {
    return res.status(500).json({ ok: false, error: "SUPABASE_ANON_KEY não configurada" });
  }
  try {
    // Consulta mínima: com RLS, sem login, volta lista vazia, mas toca o banco.
    const resp = await fetch(`${SUPABASE_URL}/rest/v1/bills?select=id&limit=1`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    });
    res.setHeader("Cache-Control", "no-store");
    res
      .status(resp.ok ? 200 : 502)
      .json({ ok: resp.ok, supabase_status: resp.status, em: new Date().toISOString() });
  } catch (err) {
    res.status(502).json({ ok: false, error: String(err) });
  }
}
