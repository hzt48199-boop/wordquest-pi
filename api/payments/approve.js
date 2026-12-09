// POST /api/payments/approve — Pi 支付第一步：服务端确认。
// 前端 Pi.createPayment 的 onReadyForServerApproval 回调会调这里；
// 本函数用 Server API Key 调 Pi Platform API 完成 approve。
// PI_API_KEY 在部署平台的环境变量里设置，绝不能放进前端代码。
// 拿到 Key 的前提：在 Pi Developer Console 注册应用后生成。
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const apiKey = process.env.PI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'PI_API_KEY not configured',
      detail: 'Register the app in the Pi Developer Console and set PI_API_KEY as an environment variable.',
    });
  }
  const { paymentId } = req.body || {};
  if (!paymentId) {
    return res.status(400).json({ error: 'paymentId required' });
  }
  try {
    const r = await fetch(
      `https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}/approve`,
      { method: 'POST', headers: { Authorization: `Key ${apiKey}` } }
    );
    const data = await r.json().catch(() => ({}));
    return res.status(r.status).json(data);
  } catch (e) {
    return res.status(502).json({ error: 'Upstream Pi API error', detail: String(e && e.message ? e.message : e) });
  }
}
