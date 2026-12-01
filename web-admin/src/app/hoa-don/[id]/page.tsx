'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Protected, useAuth } from '../../../components/auth-provider';
import { ActionButton } from '../../../components/ui/action-button';
import { SmartBackLink } from '../../../components/ui/back-button';
import { ProductImage } from '../../../components/ui/product-image';
import { StatusBadge } from '../../../components/ui/status-badge';
import { useToast } from '../../../components/ui/toast-provider';
import { errorMessage } from '../../../lib/auth-api';
import { QRCodeSVG } from 'qrcode.react';
import * as api from '../../../lib/invoices-api';
import {
  buildInvoiceReturnQrUrl,
  formatPaymentReferenceLabel,
  getInvoiceCashTenderInfo,
} from '../../../lib/invoice-receipt';
import { printInvoice } from '../../../lib/print-invoice';

const money = (value: number) => new Intl.NumberFormat('vi-VN').format(Math.round(value)) + ' đ';
const dateTime = (value: string | null) =>
  value ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)) : '—';
const paymentName: Record<api.PaymentMethod, string> = {
  CASH: 'Tiền mặt',
  QR: 'QR / chuyển khoản',
  CARD: 'Giao dịch cũ',
};

function InvoiceDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { showToast } = useToast();
  const canReturn = !!user && (user.permissions.includes('returns.manage') || user.permissions.includes('*'));
  const canCancel = !!user && (user.permissions.includes('invoices.cancel') || user.permissions.includes('*'));
  const [invoice, setInvoice] = useState<api.Invoice | null>(null);
  const [error, setError] = useState('');
  const [returnOpen, setReturnOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [restock, setRestock] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setError('');
      setInvoice(await api.getInvoice(id));
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };

  useEffect(() => {
    void load();
  }, [id]);

  const returned = useMemo(() => {
    const values = new Map<string, number>();
    for (const salesReturn of invoice?.salesReturns ?? []) {
      for (const item of salesReturn.items) {
        values.set(item.invoiceItemId, (values.get(item.invoiceItemId) ?? 0) + item.quantity);
      }
    }
    return values;
  }, [invoice]);

  const returnableItems = useMemo(
    () =>
      invoice?.items
        .map(item => ({ ...item, remaining: item.quantity - (returned.get(item.id) ?? 0) }))
        .filter(item => item.remaining > 0) ?? [],
    [invoice, returned],
  );

  const openReturn = (targetItems = returnableItems) => {
    setQuantities(Object.fromEntries(targetItems.map(item => [item.id, item.remaining])));
    setRestock(Object.fromEntries(targetItems.map(item => [item.id, true])));
    setReturnOpen(true);
    setError('');
  };

  useEffect(() => {
    if (!invoice || typeof window === 'undefined' || new URLSearchParams(window.location.search).get('return') !== '1') return;
    if (canReturn && invoice.status === 'COMPLETED' && invoice.refundedAmount < invoice.total) {
      openReturn(returnableItems);
    } else if (invoice.status === 'CANCELLED') {
      showToast('Hóa đơn này đã hủy, không thể tạo phiếu trả hàng.', 'info');
    } else if (invoice.refundedAmount >= invoice.total) {
      showToast('Hóa đơn này đã được hoàn trả toàn bộ.', 'info');
    }
    window.history.replaceState({}, '', window.location.pathname);
  }, [invoice?.id, canReturn, returnableItems]);

  const refundPreview = invoice
    ? returnableItems.reduce(
        (sum, item) =>
          sum + Math.round(item.unitPrice * (invoice.subtotal ? invoice.total / invoice.subtotal : 0)) * (quantities[item.id] ?? 0),
        0,
      )
    : 0;

  const submitReturn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!invoice) return;
    const data = new FormData(event.currentTarget);
    const items = returnableItems
      .filter(item => (quantities[item.id] ?? 0) > 0)
      .map(item => ({ invoiceItemId: item.id, quantity: quantities[item.id]!, restock: restock[item.id] ?? true }));
    if (!items.length) {
      setError('Vui lòng chọn ít nhất một sản phẩm và nhập số lượng trả.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const updated = await api.createSalesReturn(invoice.id, {
        reason: String(data.get('reason')),
        refundMethod: data.get('refundMethod') as api.NewPaymentMethod,
        items,
      });
      setInvoice(updated);
      setReturnOpen(false);
      showToast(`Đã tạo phiếu trả hàng và ghi nhận hoàn ${money(updated.refundedAmount - invoice.refundedAmount)}.`);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const submitCancel = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!invoice) return;
    setBusy(true);
    setError('');
    try {
      const updated = await api.cancelInvoice(invoice.id, cancelReason.trim());
      setInvoice(updated);
      setCancelOpen(false);
      setCancelReason('');
      showToast(`Đã hủy hóa đơn ${updated.code} và ghi nhận hoàn tồn kho.`);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  if (error && !invoice) {
    return (
      <div className="ui-error" role="alert">
        {error} <button onClick={load}>Thử lại</button>
      </div>
    );
  }
  if (!invoice) return <p role="status">Đang tải chi tiết hóa đơn…</p>;

  const fullyReturned = invoice.refundedAmount >= invoice.total;
  const cashTenderInfo = getInvoiceCashTenderInfo(invoice);
  const returnQrUrl = buildInvoiceReturnQrUrl(invoice.id);

  return (
    <div className="suite-page invoice-detail-page">
      <div className="detail-back">
        <SmartBackLink fallbackHref="/hoa-don" label="‹ Quay lại trang trước" />
      </div>
      <header className="detail-heading">
        <div>
          <div className="breadcrumb">
            Bán hàng <span>›</span> Hóa đơn <span>›</span> {invoice.code}
          </div>
          <h1>{invoice.code}</h1>
          <p>
            {invoice.store.name} · {invoice.shift.posCode} · {dateTime(invoice.completedAt)}
          </p>
        </div>
        <div>
          <StatusBadge
            tone={
              invoice.status === 'CANCELLED'
                ? 'red'
                : fullyReturned
                  ? 'violet'
                  : invoice.refundedAmount > 0
                    ? 'amber'
                    : 'green'
            }
          >
            {invoice.status === 'CANCELLED'
              ? 'Đã hủy'
              : fullyReturned
                ? 'Đã trả toàn bộ'
                : invoice.refundedAmount > 0
                  ? 'Đã trả một phần'
                  : 'Hoàn tất'}
          </StatusBadge>
          <ActionButton tone="print" onClick={() => printInvoice(invoice)}>
            In hóa đơn
          </ActionButton>
          {canReturn && invoice.status === 'COMPLETED' && !fullyReturned && returnableItems.length > 0 && (
            <ActionButton tone="danger" onClick={() => openReturn()}>
              Tạo phiếu trả hàng
            </ActionButton>
          )}
          {canCancel &&
            invoice.status === 'COMPLETED' &&
            invoice.salesReturns.length === 0 &&
            invoice.shift.status === 'OPEN' && (
              <ActionButton
                tone="danger"
                onClick={() => {
                  setError('');
                  setCancelOpen(true);
                }}
              >
                Hủy hóa đơn
              </ActionButton>
            )}
        </div>
      </header>

      <div className="invoice-two-col-layout">
        {/* BẢNG BÊN TRÁI: THÔNG TIN GIAO DỊCH + THANH TOÁN + MÃ QR */}
        <aside className="detail-card invoice-unified-left">
          <div className="invoice-left-section">
            <h2>Thông tin giao dịch</h2>
            <dl>
              <div>
                <dt>Khách mua</dt>
                <dd>{invoice.customerName || 'Khách vãng lai'}</dd>
              </div>
              <div>
                <dt>Hình thức bán</dt>
                <dd>Bán lẻ trực tiếp tại quầy POS</dd>
              </div>
              <div>
                <dt>Thu ngân</dt>
                <dd>{invoice.cashier.name}</dd>
              </div>
              <div>
                <dt>Ca làm việc</dt>
                <dd>
                  {invoice.shift.code} · {invoice.shift.name}
                </dd>
              </div>
            </dl>
          </div>

          <div className="invoice-left-section">
            <h2>Thanh toán</h2>
            <dl>
              {invoice.payments.map(payment => {
                const refLabel = formatPaymentReferenceLabel(payment.method, payment.reference);
                return (
                  <div key={payment.id}>
                    <dt>
                      {paymentName[payment.method]}
                      {refLabel && payment.method !== 'CASH' ? ` · ${refLabel}` : ''}
                    </dt>
                    <dd>{money(payment.amount)}</dd>
                  </div>
                );
              })}
              {cashTenderInfo && (
                <>
                  <div>
                    <dt>Tiền mặt khách đưa</dt>
                    <dd>
                      <strong>{money(cashTenderInfo.tendered)}</strong>
                    </dd>
                  </div>
                  <div>
                    <dt>Tiền thừa trả khách</dt>
                    <dd className="positive">
                      <strong>{money(cashTenderInfo.change)}</strong>
                    </dd>
                  </div>
                </>
              )}
              <div>
                <dt>Thanh toán</dt>
                <dd>
                  <strong style={{ fontSize: 16, color: '#0f766e' }}>{money(invoice.total)}</strong>
                </dd>
              </div>
            </dl>
          </div>

          <div className="invoice-left-section is-qr">
            <h2>Mã QR tra cứu và đổi trả</h2>
            <div className="invoice-return-qr-body">
              <div className="invoice-return-qr-frame">
                <QRCodeSVG value={returnQrUrl} size={120} level="M" includeMargin />
              </div>
              <div className="invoice-return-qr-copy">
                <strong>{invoice.code}</strong>
                <p>
                  Quét mã QR dưới chân hóa đơn K80 bằng Camera POS hoặc điện thoại để mở nhanh phiếu đổi trả.
                </p>
                <div className="invoice-return-qr-actions">
                  <ActionButton tone="print" onClick={() => printInvoice(invoice)}>
                    In bill K80 có QR
                  </ActionButton>
                  {canReturn && invoice.status === 'COMPLETED' && !fullyReturned && returnableItems.length > 0 && (
                    <ActionButton tone="view" onClick={() => openReturn()}>
                      Mở phiếu trả hàng
                    </ActionButton>
                  )}
                </div>
              </div>
            </div>
          </div>
        </aside>

        {/* BẢNG BÊN PHẢI: SẢN PHẨM BÁN RA + LỊCH SỬ TRẢ HÀNG */}
        <div className="invoice-unified-right">
          <section className="detail-table">
            <header>
              <div>
                <h2>Sản phẩm bán ra</h2>
                <p>Danh sách mặt hàng khách mua ({invoice.items.length} dòng sản phẩm).</p>
              </div>
            </header>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Mã SP</th>
                    <th>Sản phẩm</th>
                    <th>ĐVT</th>
                    <th className="numeric">Số lượng</th>
                    {invoice.salesReturns.length > 0 && <th className="numeric">Còn trả được</th>}
                    <th className="numeric">Đơn giá</th>
                    <th className="numeric">Thành tiền</th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.items.map(item => {
                    const returnedQuantity = returned.get(item.id) ?? 0;
                    return (
                      <tr key={item.id}>
                        <td>
                          <strong className="document-code">{item.productCode}</strong>
                        </td>
                        <td>
                          <div className="invoice-product-cell">
                            {item.sku.product.imageUrl ? (
                              <img src={item.sku.product.imageUrl} alt="" />
                            ) : (
                              <span aria-hidden="true">{item.productName.slice(0, 1)}</span>
                            )}
                            <strong>{item.productName}</strong>
                          </div>
                        </td>
                        <td>{item.unit}</td>
                        <td className="numeric">
                          <strong>{item.quantity}</strong>
                        </td>
                        {invoice.salesReturns.length > 0 && (
                          <td className="numeric positive">
                            <strong>{item.quantity - returnedQuantity}</strong>
                          </td>
                        )}
                        <td className="numeric">{money(item.unitPrice)}</td>
                        <td className="numeric">
                          <strong>{money(item.lineTotal)}</strong>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {invoice.salesReturns.length > 0 && (
            <section className="detail-table return-history">
              <header>
                <div>
                  <h2>Lịch sử trả hàng và hoàn tiền</h2>
                  <p>Mỗi phiếu lưu người xử lý, phương thức hoàn và trạng thái nhập lại kho.</p>
                </div>
              </header>
              {invoice.salesReturns.map(salesReturn => (
                <article key={salesReturn.id}>
                  <div>
                    <strong>{salesReturn.code}</strong>
                    <span>
                      {dateTime(salesReturn.createdAt)} · {salesReturn.processedBy.name}
                    </span>
                    <StatusBadge tone="red">Hoàn {money(salesReturn.refundAmount)}</StatusBadge>
                  </div>
                  <p>
                    <b>Lý do:</b> {salesReturn.reason} · <b>Hình thức:</b> {paymentName[salesReturn.refundMethod]}
                    {salesReturn.refundReference ? ` · ${salesReturn.refundReference}` : ''}
                  </p>
                  <ul>
                    {salesReturn.items.map(item => (
                      <li key={item.id}>
                        <span>
                          {item.invoiceItem.productCode} · {item.invoiceItem.productName}
                        </span>
                        <strong>
                          {item.quantity} {item.invoiceItem.unit} · {money(item.lineRefund)}
                        </strong>
                        <StatusBadge tone={item.restock ? 'green' : 'neutral'}>
                          {item.restock ? 'Đã nhập lại kho' : 'Không nhập kho'}
                        </StatusBadge>
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </section>
          )}

          {invoice.status === 'CANCELLED' && (
            <section className="invoice-cancel-note">
              <strong>Hóa đơn đã hủy</strong>
              <p>{invoice.cancellationReason}</p>
              <small>
                {dateTime(invoice.cancelledAt)} · {invoice.cancelledBy?.name ?? 'Người dùng hệ thống'}
              </small>
            </section>
          )}
        </div>
      </div>

      <section className="invoice-print-receipt" aria-label="Hóa đơn in">
        <header
          className="receipt-brand"
          style={{ display: 'grid', gridTemplateColumns: '1fr', justifyItems: 'center', gap: 3, textAlign: 'center' }}
        >
          <img src="/logo.png" alt="" style={{ display: 'block', width: 52, height: 52, objectFit: 'contain' }} />
          <strong style={{ display: 'block', fontSize: 20, lineHeight: 1.1 }}>FreshMart</strong>
          <span style={{ display: 'block', fontSize: 11 }}>HÓA ĐƠN BÁN HÀNG</span>
          <b style={{ display: 'block', fontSize: 13 }}>{invoice.code}</b>
        </header>
        <h2 className="receipt-copy-title" style={{ margin: '9px 0 5px', textAlign: 'center', fontSize: 13 }}>
          IN LẠI - HÓA ĐƠN THANH TOÁN
        </h2>
        <p className="receipt-store" style={{ margin: '5px 0', textAlign: 'center', fontWeight: 700 }}>
          {invoice.store.name} - {invoice.shift.posCode}
        </p>
        <div
          className="receipt-meta"
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr',
            gap: 5,
            margin: '8px 0',
            padding: '7px 0',
            borderTop: '1px solid #777',
            borderBottom: '1px solid #777',
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '70px 1fr', gap: '3px 5px', alignContent: 'start' }}>
            <span>Mã HĐ</span>
            <b>#{invoice.code}</b>
            <span>Khách</span>
            <b>{invoice.customerName || 'Khách lẻ'}</b>
            <span>SĐT</span>
            <b>{invoice.customerPhone || '—'}</b>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '70px 1fr', gap: '3px 5px', alignContent: 'start' }}>
            <span>Thu ngân</span>
            <b>{invoice.cashier.name}</b>
            <span>Ngày giờ</span>
            <b>{dateTime(invoice.completedAt)}</b>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Tên hàng / SL × Đơn giá</th>
              <th>Thành tiền</th>
            </tr>
          </thead>
          <tbody>
            {invoice.items.map(item => (
              <tr key={item.id}>
                <td>
                  <strong>{item.productName}</strong>
                  <small>
                    {item.productCode} · {item.quantity} {item.unit} × {money(item.unitPrice)}
                  </small>
                </td>
                <td>{money(item.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="receipt-item-count">
          Tổng số mặt hàng: {invoice.items.reduce((sum, item) => sum + item.quantity, 0)}
        </p>
        <dl>
          <div className="receipt-total">
            <dt>THANH TOÁN</dt>
            <dd>{money(invoice.total)}</dd>
          </div>
          {invoice.payments.map(payment => (
            <div key={payment.id}>
              <dt>{paymentName[payment.method]}</dt>
              <dd>{money(payment.amount)}</dd>
            </div>
          ))}
          {cashTenderInfo && (
            <>
              <div>
                <dt>Tiền khách đưa</dt>
                <dd>{money(cashTenderInfo.tendered)}</dd>
              </div>
              <div>
                <dt>Tiền thừa trả khách</dt>
                <dd>
                  <strong>{money(cashTenderInfo.change)}</strong>
                </dd>
              </div>
            </>
          )}
        </dl>
        {invoice.status === 'CANCELLED' && <strong className="receipt-cancelled">HÓA ĐƠN ĐÃ HỦY</strong>}
        <div style={{ textAlign: 'center', margin: '8px 0' }}>
          <QRCodeSVG value={returnQrUrl} size={112} level="M" includeMargin />
          <small style={{ display: 'block', marginTop: 3 }}>Quét QR tra cứu / đổi trả hàng</small>
        </div>
        <footer>
          <strong>Cảm ơn quý khách!</strong>
          <span>Hẹn gặp lại</span>
          <small>FreshMart - {invoice.store.name}</small>
        </footer>
      </section>

      {returnOpen && (
        <div
          className="ui-modal"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setReturnOpen(false);
          }}
        >
          <form className="ui-modal-card sales-return-modal" onSubmit={submitReturn}>
            <header>
              <div>
                <h2>Tạo phiếu trả hàng</h2>
                <p>
                  {invoice.code} · tối đa còn lại {money(invoice.total - invoice.refundedAmount)}
                </p>
              </div>
              <button type="button" onClick={() => setReturnOpen(false)} aria-label="Đóng">
                ×
              </button>
            </header>
            {error && (
              <div className="ui-error" role="alert">
                {error}
              </div>
            )}
            <fieldset className="sales-return-fieldset">
              <legend>Sản phẩm trả (đã tự điền số lượng khách mua)</legend>
              <div className="sales-return-lines">
                {returnableItems.map(item => (
                  <div key={item.id} className="sales-return-line-card">
                    <div className="sales-return-product">
                      <ProductImage src={item.sku.product.imageUrl} name={item.productName} size="md" />
                      <div className="sales-return-product-copy">
                        <strong>{item.productName}</strong>
                        <small>
                          Mã SP: {item.productCode} · Khách đã mua: <b>{item.quantity} {item.unit}</b> · Còn trả được:{' '}
                          <b>{item.remaining} {item.unit}</b>
                        </small>
                      </div>
                    </div>
                    <label className="sales-return-qty-field">
                      <span>Số lượng trả ({item.unit})</span>
                      <input
                        type="number"
                        min={0}
                        max={item.remaining}
                        value={quantities[item.id] ?? ''}
                        onChange={event =>
                          setQuantities(old => {
                            const next = { ...old };
                            if (event.target.value === '') delete next[item.id];
                            else next[item.id] = Math.max(0, Math.min(item.remaining, Number(event.target.value) || 0));
                            return next;
                          })
                        }
                      />
                    </label>
                    <label className="check sales-return-restock-check">
                      <input
                        type="checkbox"
                        checked={restock[item.id] ?? true}
                        onChange={event => setRestock(old => ({ ...old, [item.id]: event.target.checked }))}
                      />
                      <span>Nhập lại kho</span>
                    </label>
                  </div>
                ))}
              </div>
            </fieldset>
            <div className="form-grid">
              <label>
                Lý do trả hàng
                <textarea
                  name="reason"
                  required
                  minLength={3}
                  maxLength={500}
                  rows={3}
                  placeholder="Ví dụ: hàng lỗi, khách đổi ý, sai quy cách…"
                />
              </label>
              <label>
                Phương thức hoàn tiền
                <select name="refundMethod" defaultValue="CASH">
                  <option value="CASH">Tiền mặt</option>
                  <option value="QR">QR / chuyển khoản</option>
                </select>
              </label>
            </div>
            <div className="return-refund-preview">
              <span>Số tiền dự kiến hoàn</span>
              <strong>{money(refundPreview)}</strong>
            </div>
            <footer>
              <ActionButton tone="more" onClick={() => setReturnOpen(false)}>
                Đóng
              </ActionButton>
              <ActionButton tone="danger" type="submit" disabled={busy}>
                {busy ? 'Đang xử lý…' : 'Xác nhận trả hàng'}
              </ActionButton>
            </footer>
          </form>
        </div>
      )}

      {cancelOpen && (
        <div
          className="ui-modal"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !busy) setCancelOpen(false);
          }}
        >
          <form className="ui-modal-card" onSubmit={submitCancel}>
            <header>
              <div>
                <h2>Hủy hóa đơn {invoice.code}</h2>
                <p>Hệ thống sẽ hoàn tồn kho và điều chỉnh doanh thu ca theo giao dịch.</p>
              </div>
              <button type="button" aria-label="Đóng" disabled={busy} onClick={() => setCancelOpen(false)}>
                ×
              </button>
            </header>
            {error && (
              <div className="ui-error" role="alert">
                {error}
              </div>
            )}
            <label>
              Lý do hủy
              <textarea
                autoFocus
                required
                minLength={3}
                maxLength={500}
                value={cancelReason}
                onChange={event => setCancelReason(event.target.value)}
                placeholder="Ghi rõ lý do hủy hóa đơn"
              />
            </label>
            <footer>
              <ActionButton tone="more" onClick={() => setCancelOpen(false)} disabled={busy}>
                Đóng
              </ActionButton>
              <ActionButton tone="danger" type="submit" disabled={busy || cancelReason.trim().length < 3}>
                {busy ? 'Đang hủy…' : 'Xác nhận hủy'}
              </ActionButton>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
}

export default function InvoiceDetailPage() {
  return (
    <Protected permission="invoices.read">
      <InvoiceDetail />
    </Protected>
  );
}
