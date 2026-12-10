/**
 * Integrasi ToyyibPay (FPX). Dokumentasi API: https://toyyibpay.com/apireference/
 *
 * Aliran:
 *   1. createBill()  -> dapat BillCode, hantar guru ke {baseUrl}/{BillCode}
 *   2. ToyyibPay POST ke callback URL kita (status 1 = berjaya)
 *   3. Kita TIDAK percaya callback sahaja: getBillTransactions() disemak semula
 *      dengan ToyyibPay sebelum langganan diaktifkan.
 */

export async function createBill(cfg, { orderRef, name, description, amountCents, payorName, payorEmail, payorPhone, returnUrl, callbackUrl }) {
  const body = new URLSearchParams({
    userSecretKey: cfg.secretKey,
    categoryCode: cfg.categoryCode,
    billName: name.slice(0, 30), // had ToyyibPay: 30 aksara
    billDescription: description.slice(0, 100), // had: 100 aksara
    billPriceSetting: '1', // harga tetap
    billPayorInfo: '1', // wajib maklumat pembayar
    billAmount: String(amountCents), // dalam sen
    billReturnUrl: returnUrl,
    billCallbackUrl: callbackUrl,
    billExternalReferenceNo: orderRef,
    billTo: payorName,
    billEmail: payorEmail,
    billPhone: payorPhone,
    billPaymentChannel: '0', // 0 = FPX
    billChargeToCustomer: '1', // caj FPX ditanggung pembayar (tukar ikut polisi anda)
  });
  const res = await fetch(`${cfg.baseUrl}/index.php/api/createBill`, { method: 'POST', body });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`ToyyibPay createBill: respons tidak sah: ${text.slice(0, 200)}`);
  }
  const billCode = Array.isArray(data) && data[0]?.BillCode;
  if (!billCode) throw new Error(`ToyyibPay createBill gagal: ${text.slice(0, 200)}`);
  return { billCode, paymentUrl: `${cfg.baseUrl}/${billCode}` };
}

/** Pulangkan transaksi berjaya (billpaymentStatus "1") bagi bil ini, atau null. */
export async function findPaidTransaction(cfg, billCode) {
  const body = new URLSearchParams({ billCode, billpaymentStatus: '1' });
  const res = await fetch(`${cfg.baseUrl}/index.php/api/getBillTransactions`, { method: 'POST', body });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null; // ToyyibPay memulangkan teks seperti "[KEY-DID-NOT-EXIST]" jika tiada
  }
  if (!Array.isArray(data)) return null;
  return data.find((t) => String(t.billpaymentStatus) === '1') || null;
}
