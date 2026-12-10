/**
 * Integrasi BCL.my (Bayarcash). Rujukan API: https://api-reference.bcl.my/
 *
 * Aliran:
 *   1. createPaymentLink() -> POST /payment-link, dapat `payment_link`; hantar guru ke situ.
 *   2. Selepas bayar, BCL menghantar guru ke "thank-you page" akaun (Platform Setup →
 *      Link Configuration) dan memanggil webhook (jika ditetapkan).
 *   3. BCL TIDAK menandatangani webhook. Oleh itu kita sentiasa menyemak status sebenar
 *      dengan GET /transaction/{order_number} sebelum mengaktifkan langganan.
 *      (Endpoint tunggal /transaction/ berfungsi untuk Test Mode dan live;
 *      /transactions/ hanya untuk live.)
 */

const STATUS_SUCCESS = 3;
const STATUS_FAILED = 2;

function headers(cfg) {
  return {
    Authorization: `Bearer ${cfg.apiToken}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    // BCL menolak User-Agent lalai (curl, python-requests): wajib hantar nama app sendiri.
    'User-Agent': cfg.userAgent,
  };
}

async function readJson(res, what) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`BCL ${what}: respons bukan JSON (HTTP ${res.status}): ${text.slice(0, 200)}`);
  }
}

/** Tukar 0123456789 / 60123456789 kepada +60123456789 (format antarabangsa BCL). */
export function toInternationalPhone(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('60')) return `+${digits}`;
  if (digits.startsWith('0')) return `+6${digits}`;
  return `+${digits}`;
}

export async function createPaymentLink(cfg, { orderRef, amountCents, payorName, payorEmail, payorPhone, remarks }) {
  const body = {
    order_number: orderRef, // maks 64 aksara [A-Za-z0-9._-/], tidak boleh bermula "LINK-"
    amount: amountCents / 100, // dalam RM
    payer_name: payorName.slice(0, 255),
    payer_email: payorEmail.slice(0, 255),
    payer_telephone_number: toInternationalPhone(payorPhone),
    portal_key: cfg.portalKey,
    remarks: (remarks || '').slice(0, 500),
  };
  if (cfg.paymentChannel) body.payment_channel = Number(cfg.paymentChannel);
  else body.let_user_choose_payment = true;

  const res = await fetch(`${cfg.baseUrl}/payment-link`, { method: 'POST', headers: headers(cfg), body: JSON.stringify(body) });
  const data = await readJson(res, 'payment-link');
  if (!res.ok || !data?.data?.payment_link) {
    const detail = data?.errors ? JSON.stringify(data.errors) : data?.message || '';
    throw new Error(`BCL payment-link gagal (HTTP ${res.status}): ${detail}`.slice(0, 400));
  }
  return { paymentUrl: data.data.payment_link, orderNumber: String(data.data.order_number || orderRef) };
}

/**
 * Status sebenar transaksi daripada BCL.
 * @returns {{status:'paid'|'failed'|'pending', amountCents:number|null, raw:object}|null}
 *          null jika transaksi tidak dijumpai.
 */
export async function getTransactionStatus(cfg, orderNumber) {
  const res = await fetch(`${cfg.baseUrl}/transaction/${encodeURIComponent(orderNumber)}`, { headers: headers(cfg) });
  if (res.status === 404) return null;
  const data = await readJson(res, 'transaction');
  if (!res.ok) throw new Error(`BCL transaction gagal (HTTP ${res.status}): ${data?.message || ''}`);
  const tx = data?.data?.transaction;
  if (!tx) return null;
  const code = tx.status == null ? null : Number(tx.status);
  const amount = Number(tx.amount);
  return {
    status: code === STATUS_SUCCESS ? 'paid' : code === STATUS_FAILED ? 'failed' : 'pending',
    amountCents: Number.isFinite(amount) ? Math.round(amount * 100) : null,
    raw: { status: code, payment_status: data.data.payment_status },
  };
}
