'use client';

import { useEffect, useState } from 'react';
import { Protected } from '../../components/auth-provider';
import { ActionButton, ActionLink } from '../../components/ui/action-button';
import { MetricCard, MetricGrid } from '../../components/ui/metric-card';
import { FilterToolbar } from '../../components/ui/page-kit';
import { ProductIdentity } from '../../components/ui/product-image';
import { TablePagination } from '../../components/ui/table-pagination';
import { TableState } from '../../components/ui/table-state';
import { useToast } from '../../components/ui/toast-provider';
import { api as requestApi, errorMessage } from '../../lib/auth-api';
import * as api from '../../lib/purchase-orders-api';

const empty: api.SupplierReturnList = {
  items: [],
  pagination: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
  summary: { total: 0, totalAmount: 0 },
};
const money = (value: number) => `${new Intl.NumberFormat('vi-VN').format(Math.round(value))} đ`;
const dateTime = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));

function SupplierReturnsPage() {
  const { showToast } = useToast();
  const [lots, setLots] = useState<
    { id: string; code: string; purchaseOrderItemId: string | null; quantity: number; inventory: { warehouseId: string } }[]
  >([]);
  const [lotIds, setLotIds] = useState<Record<string, string>>({});
  const [result, setResult] = useState(empty);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [orders, setOrders] = useState<api.PurchaseOrder[]>([]);
  const [order, setOrder] = useState<api.PurchaseOrder | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setResult(await api.getSupplierReturns({ q: q.trim() || undefined, page }));
    } catch (reason) {
      showToast(errorMessage(reason), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(load, 200);
    return () => clearTimeout(timer);
  }, [q, page]);

  const openCreate = async () => {
    setModal(true);
    setOrder(null);
    setQuantities({});
    try {
      setLots(await requestApi('inventory-lots'));
      setLotIds({});
      setOrders((await api.getPurchaseOrders({ status: 'all', page: 1 })).items.filter(value => value.totalReceived > 0));
    } catch (reason) {
      showToast(errorMessage(reason), 'error');
    }
  };

  const chooseOrder = (id: string) => {
    const selected = orders.find(value => value.id === id) ?? null;
    setOrder(selected);
    setQuantities({});
    setLotIds({});
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!order) return;
    const items = order.items
      .filter(item => (quantities[item.id] ?? 0) > 0)
      .map(item => ({
        purchaseOrderItemId: item.id,
        quantity: quantities[item.id]!,
        lotId: lotIds[item.id] || undefined,
      }));
    if (!items.length) return showToast('Chọn ít nhất một mặt hàng cần trả.', 'error');
    setBusy(true);
    try {
      const data = new FormData(event.currentTarget);
      await api.createSupplierReturn(order.id, { reason: String(data.get('reason')), items });
      setModal(false);
      showToast('Đã tạo phiếu trả hàng nhà cung cấp, giảm tồn và điều chỉnh công nợ.');
      await load();
    } catch (reason) {
      showToast(errorMessage(reason), 'error');
    } finally {
      setBusy(false);
    }
  };

  const estimatedReturnAmount = order
    ? order.items.reduce((sum, item) => sum + (quantities[item.id] ?? 0) * item.unitCost, 0)
    : 0;

  return (
    <div className="suite-page supplier-returns-page">
      <header className="suite-heading">
        <div>
          <div className="breadcrumb">
            Mua hàng <span>›</span> Trả hàng NCC
          </div>
          <h1>Trả hàng nhà cung cấp</h1>
          <p>Trả hàng đã nhập về nhà cung cấp, giảm tồn kho và điều chỉnh công nợ chưa thanh toán.</p>
        </div>
        <ActionButton tone="danger" onClick={openCreate}>
          ＋ Tạo phiếu trả NCC
        </ActionButton>
      </header>

      <MetricGrid className="suite-kpis">
        <MetricCard tone="blue" label="TỔNG PHIẾU TRẢ" value={result.summary.total} />
        <MetricCard tone="red" label="GIÁ TRỊ ĐÃ TRẢ" value={money(result.summary.totalAmount)} />
      </MetricGrid>

      <section className="suite-panel panel">
        <FilterToolbar
          searchValue={q}
          onSearchChange={setQ}
          searchPlaceholder="Tìm mã phiếu, đơn mua hàng hoặc nhà cung cấp…"
          onClear={() => setQ('')}
        />
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Phiếu trả</th>
                <th>Đơn mua hàng gốc</th>
                <th>Nhà cung cấp</th>
                <th>Kho xuất trả</th>
                <th>Mặt hàng</th>
                <th>Lý do</th>
                <th>Người xử lý</th>
                <th className="numeric">Giá trị</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9}>
                    <TableState message="Đang tải…" loading />
                  </td>
                </tr>
              ) : result.items.length ? (
                result.items.map(item => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.code}</strong>
                      <small>{dateTime(item.createdAt)}</small>
                    </td>
                    <td>
                      <code>{item.purchaseOrder.code}</code>
                    </td>
                    <td>{item.supplier.name}</td>
                    <td>{item.warehouse.name}</td>
                    <td>
                      {item.items.reduce((sum, line) => sum + line.quantity, 0)} đơn vị · {item.items.length} sản phẩm
                    </td>
                    <td>{item.reason}</td>
                    <td>{item.processedBy.name}</td>
                    <td className="numeric negative">
                      <strong>{money(item.totalAmount)}</strong>
                    </td>
                    <td>
                      <ActionLink tone="view" href={`/don-mua-hang/${item.purchaseOrder.id}`}>
                        Xem đơn mua hàng
                      </ActionLink>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9}>
                    <TableState message="Chưa có phiếu trả hàng nhà cung cấp." />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          page={page}
          totalPages={result.pagination.totalPages}
          shown={result.items.length}
          total={result.pagination.total}
          noun="phiếu trả NCC"
          onChange={setPage}
        />
      </section>

      {modal && (
        <div
          className="ui-modal"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !busy) setModal(false);
          }}
        >
          <form
            className="ui-modal-card supplier-return-modal"
            style={{ width: 'min(820px, calc(100vw - 32px))' }}
            onSubmit={submit}
          >
            <header>
              <div>
                <h2>Tạo phiếu trả hàng NCC</h2>
                <p>Chỉ trả được hàng đã nhận thực tế và phần công nợ chưa thanh toán.</p>
              </div>
              <button type="button" aria-label="Đóng" onClick={() => setModal(false)}>
                ×
              </button>
            </header>

            <label>
              Đơn mua hàng
              <select required value={order?.id ?? ''} onChange={event => chooseOrder(event.target.value)}>
                <option value="">Chọn đơn mua hàng đã nhận hàng</option>
                {orders.map(value => (
                  <option key={value.id} value={value.id}>
                    {value.code} · {value.supplier.name} · Đã nhận {value.totalReceived} đơn vị ({value.warehouse.name})
                  </option>
                ))}
              </select>
            </label>

            {order && (
              <div className="supplier-return-lines">
                {order.items
                  .filter(item => item.receivedQuantity > 0)
                  .map(item => {
                    const availableLots = lots.filter(
                      lot =>
                        lot.purchaseOrderItemId === item.id &&
                        lot.quantity > 0 &&
                        lot.inventory.warehouseId === order.warehouse.id,
                    );
                    const chosenLot = availableLots.find(l => l.id === lotIds[item.id]);
                    const maxReturnable = chosenLot
                      ? Math.min(item.receivedQuantity, chosenLot.quantity)
                      : item.receivedQuantity;
                    const unitName = item.sku.product.unit || 'đơn vị';

                    return (
                      <div key={item.id} className="supplier-return-item-card">
                        <div className="supplier-return-item-top">
                          <ProductIdentity
                            name={item.sku.product.name}
                            code={item.sku.product.code}
                            imageUrl={item.sku.product.imageUrl}
                          />
                          <div className="supplier-return-received-pill">
                            <span>
                              Số lượng đã nhập: <strong>{item.receivedQuantity} {unitName}</strong>
                            </span>
                            <small>
                              Đơn giá nhập: {money(item.unitCost)} / {unitName} · Tối đa trả được:{' '}
                              <b>{maxReturnable} {unitName}</b>
                            </small>
                          </div>
                        </div>

                        <div className="supplier-return-item-inputs">
                          <label>
                            <span>Lô hàng xuất trả</span>
                            <select
                              aria-label="Lô trả nhà cung cấp"
                              value={lotIds[item.id] ?? ''}
                              onChange={e => {
                                const nextLotId = e.target.value;
                                const lotObj = availableLots.find(l => l.id === nextLotId);
                                const nextMax = lotObj ? Math.min(item.receivedQuantity, lotObj.quantity) : item.receivedQuantity;
                                setLotIds(old => ({ ...old, [item.id]: nextLotId }));
                                setQuantities(old => {
                                  if (!old[item.id]) return old;
                                  return { ...old, [item.id]: Math.min(old[item.id]!, nextMax) };
                                });
                              }}
                            >
                              <option value="">
                                {availableLots.length ? 'Chọn lô hàng cần trả' : 'Không chia lô riêng'}
                              </option>
                              {availableLots.map(lot => (
                                <option key={lot.id} value={lot.id}>
                                  {lot.code} · tồn lô {lot.quantity} {unitName}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label>
                            <span>
                              Số lượng trả (tối đa {maxReturnable} {unitName})
                            </span>
                            <input
                              type="number"
                              min={0}
                              max={maxReturnable}
                              placeholder={`0 – ${maxReturnable}`}
                              value={quantities[item.id] ?? ''}
                              onChange={event =>
                                setQuantities(old => {
                                  const next = { ...old };
                                  if (event.target.value === '') delete next[item.id];
                                  else next[item.id] = Math.max(0, Math.min(maxReturnable, Number(event.target.value) || 0));
                                  return next;
                                })
                              }
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}

            <label>
              Lý do trả hàng NCC
              <textarea
                name="reason"
                required
                minLength={3}
                maxLength={500}
                rows={3}
                placeholder="Ví dụ: hàng lỗi bao bì, sai quy cách, gần hết hạn…"
              />
            </label>

            {order && (
              <div className="return-refund-preview">
                <span>Giá trị giảm trừ công nợ dự kiến</span>
                <strong>{money(estimatedReturnAmount)}</strong>
              </div>
            )}

            <footer>
              <ActionButton tone="more" onClick={() => setModal(false)}>
                Đóng
              </ActionButton>
              <ActionButton tone="danger" type="submit" disabled={busy || !order}>
                {busy ? 'Đang xử lý…' : 'Xác nhận trả NCC'}
              </ActionButton>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Protected permission="purchase_orders.read">
      <SupplierReturnsPage />
    </Protected>
  );
}
