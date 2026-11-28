'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from '../../components/app-shell';
import { TabBar } from '../../components/ui/tab-bar';
import { useAuth } from '../../components/auth-provider';
import { api } from '../../lib/auth-api';

type ChecklistItem = {
  id: string;
  category: string;
  title: string;
  description: string | null;
  completed: boolean;
  completedByName: string | null;
  completedAt: string | null;
  note: string | null;
};

type ChecklistResponse = {
  storeId: string;
  dateKey: string;
  items: ChecklistItem[];
  summary: { total: number; completed: number; percent: number };
};

type YearlyDaySummary = {
  total: number;
  completed: number;
  percent: number;
  actors: string[];
  latestAt: string | null;
};

type YearlyChecklistOverview = {
  storeId: string;
  year: number;
  today: string;
  totalTasksPerDay: number;
  recordedDays: Record<string, YearlyDaySummary>;
};

type QuickStocktake = {
  id: string;
  code: string;
  skuCode: string;
  barcode: string;
  productName: string;
  systemQuantity: number;
  actualQuantity: number;
  difference: number;
  note: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reportedByName: string;
  reviewedByName: string | null;
  reviewNote: string | null;
  createdAt: string;
};

type IncidentReport = {
  id: string;
  code: string;
  type: 'DAMAGED' | 'EXPIRED' | 'STOCK_MISMATCH' | 'IOT_DEVICE';
  title: string;
  description: string;
  relatedCode: string | null;
  relatedName: string | null;
  imageUrl: string | null;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  reportedByName: string;
  handledByName: string | null;
  resolutionNote: string | null;
  createdAt: string;
};

const INCIDENT_TYPE_LABEL: Record<string, string> = {
  DAMAGED: 'Hàng hư hỏng',
  DAMAGED_GOODS: 'Hàng hư hỏng',
  EXPIRED: 'Hàng hết hạn',
  STOCK_MISMATCH: 'Chênh lệch tồn kho',
  IOT_DEVICE: 'Sự cố thiết bị IoT',
  DEVICE_MALFUNCTION: 'Sự cố thiết bị IoT',
};

const WEEKDAY_VN = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

function buildAllDaysOfYear(year: number): Array<{ dateKey: string; month: number; displayDate: string; weekday: string }> {
  const result: Array<{ dateKey: string; month: number; displayDate: string; weekday: string }> = [];
  const cursor = new Date(Date.UTC(year, 0, 1));
  while (cursor.getUTCFullYear() === year) {
    const m = cursor.getUTCMonth() + 1;
    const d = cursor.getUTCDate();
    const mm = String(m).padStart(2, '0');
    const dd = String(d).padStart(2, '0');
    const dateKey = `${year}-${mm}-${dd}`;
    result.push({
      dateKey,
      month: m,
      displayDate: `${dd}/${mm}/${year}`,
      weekday: WEEKDAY_VN[cursor.getUTCDay()] ?? '',
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return result;
}

export default function MobileOpsManagerPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'stocktakes' | 'incidents' | 'checklist'>('stocktakes');
  const [stocktakes, setStocktakes] = useState<QuickStocktake[]>([]);
  const [incidents, setIncidents] = useState<IncidentReport[]>([]);
  const [yearlyOverview, setYearlyOverview] = useState<YearlyChecklistOverview | null>(null);
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(0); // 0 = Cả năm (365 ngày)
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'MISSING' | 'DONE' | 'FUTURE'>('ALL');
  const [checklist, setChecklist] = useState<ChecklistResponse | null>(null);
  const [checklistModalOpen, setChecklistModalOpen] = useState(false);
  const [checklistLoading, setChecklistLoading] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const canApprove = !!user && (user.globalAccess || user.permissions.includes('stocktakes.approve'));

  const loadAll = useCallback(async (yearToLoad = selectedYear) => {
    setLoading(true);
    setError('');
    try {
      const [stRes, incRes, yearRes] = await Promise.all([
        api<QuickStocktake[]>('mobile-ops/quick-stocktakes'),
        api<IncidentReport[]>('mobile-ops/incidents'),
        api<YearlyChecklistOverview>(`mobile-ops/checklist/year?year=${yearToLoad}`),
      ]);
      setStocktakes(stRes);
      setIncidents(incRes);
      setYearlyOverview(yearRes);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu vận hành Mobile.');
    } finally {
      setLoading(false);
    }
  }, [selectedYear]);

  useEffect(() => {
    if (user) void loadAll(selectedYear);
  }, [user, selectedYear, loadAll]);

  const openDayChecklist = async (dateKey: string) => {
    setChecklistModalOpen(true);
    setChecklistLoading(true);
    try {
      const detail = await api<ChecklistResponse>(`mobile-ops/checklist?date=${encodeURIComponent(dateKey)}`);
      setChecklist(detail);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể tải chi tiết checklist ngày.');
      setChecklistModalOpen(false);
    } finally {
      setChecklistLoading(false);
    }
  };

  const handleToggleChecklistItem = async (item: ChecklistItem) => {
    if (!checklist || togglingId) return;
    setTogglingId(item.id);
    try {
      await api(`mobile-ops/checklist/${item.id}/toggle`, 'PATCH', {
        completed: !item.completed,
      });
      const [freshDay, freshYear] = await Promise.all([
        api<ChecklistResponse>(`mobile-ops/checklist?date=${encodeURIComponent(checklist.dateKey)}`),
        api<YearlyChecklistOverview>(`mobile-ops/checklist/year?year=${selectedYear}`),
      ]);
      setChecklist(freshDay);
      setYearlyOverview(freshYear);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật đầu việc checklist.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleReviewStocktake = async (id: string, status: 'APPROVED' | 'REJECTED') => {
    setBusyId(id);
    try {
      await api(`mobile-ops/quick-stocktakes/${id}/review`, 'PATCH', {
        status,
        reviewNote: status === 'APPROVED' ? 'Đã xác nhận biên bản kiểm đếm từ Mobile.' : 'Yêu cầu kiểm đếm lại.',
      });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật kiểm đếm.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateIncident = async (id: string, status: 'IN_PROGRESS' | 'RESOLVED') => {
    setBusyId(id);
    try {
      await api(`mobile-ops/incidents/${id}/status`, 'PATCH', {
        status,
        resolutionNote: status === 'RESOLVED' ? 'Quản lý đã xử lý xong sự cố.' : 'Đang tiến hành xử lý.',
      });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể cập nhật sự cố.');
    } finally {
      setBusyId(null);
    }
  };

  const todayKey = yearlyOverview?.today ?? new Date().toISOString().slice(0, 10);
  const totalPerDay = yearlyOverview?.totalTasksPerDay ?? 5;

  const yearRows = useMemo(() => {
    const base = buildAllDaysOfYear(selectedYear);
    const recorded = yearlyOverview?.recordedDays ?? {};
    return base.map(d => {
      const rec = recorded[d.dateKey];
      const total = rec?.total ?? totalPerDay;
      const completed = rec?.completed ?? 0;
      const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
      const isFuture = d.dateKey > todayKey;
      const isToday = d.dateKey === todayKey;
      const isDone = !isFuture && completed >= total && total > 0;
      const isMissing = !isFuture && !isDone;
      return {
        ...d,
        total,
        completed,
        percent,
        actors: rec?.actors ?? [],
        latestAt: rec?.latestAt ?? null,
        isFuture,
        isToday,
        isDone,
        isMissing,
      };
    });
  }, [selectedYear, yearlyOverview, todayKey, totalPerDay]);

  const yearStats = useMemo(() => {
    let missing = 0;
    let done = 0;
    let future = 0;
    for (const r of yearRows) {
      if (r.isFuture) future += 1;
      else if (r.isDone) done += 1;
      else missing += 1;
    }
    return { totalDays: yearRows.length, missing, done, future };
  }, [yearRows]);

  const filteredYearRows = useMemo(() => {
    return yearRows.filter(r => {
      if (selectedMonth > 0 && r.month !== selectedMonth) return false;
      if (statusFilter === 'MISSING' && !r.isMissing) return false;
      if (statusFilter === 'DONE' && !r.isDone) return false;
      if (statusFilter === 'FUTURE' && !r.isFuture) return false;
      return true;
    });
  }, [yearRows, selectedMonth, statusFilter]);

  const pendingStocktakes = stocktakes.filter((s) => s.status === 'PENDING').length;
  const openIncidents = incidents.filter((i) => i.status !== 'RESOLVED').length;

  return (
    <AppShell user={user}>
      <div className="suite-page">
        <div className="suite-heading">
          <div>
            <h1>Vận hành Mobile Ops</h1>
            <p>Đồng bộ dữ liệu thực tế từ ứng dụng di động nhân viên kho và cửa hàng</p>
          </div>
          <div className="actions">
            <button type="button" className="secondary" onClick={() => void loadAll()} disabled={loading}>
              Làm mới
            </button>
          </div>
        </div>

        {error && <div className="ui-error" style={{ marginBottom: 12 }}>{error}</div>}

        <div className="suite-panel">
          <TabBar
            value={tab}
            onChange={(next) => setTab(next)}
            items={[
              { value: 'stocktakes', label: 'Kiểm đếm nhanh', count: pendingStocktakes },
              { value: 'incidents', label: 'Báo cáo sự cố', count: openIncidents },
              { value: 'checklist', label: `Checklist năm ${selectedYear}`, count: yearStats.missing },
            ]}
          />

          <div style={{ padding: 18 }}>
            {loading ? (
              <p className="table-state">Đang tải dữ liệu vận hành Mobile...</p>
            ) : tab === 'stocktakes' ? (
              stocktakes.length === 0 ? (
                <p className="table-state">Chưa có phiếu kiểm đếm nhanh nào gửi từ Mobile App.</p>
              ) : (
                <div className="table-scroll">
                  <table className="suite-table">
                    <thead>
                      <tr>
                        <th>Mã phiếu</th>
                        <th>Sản phẩm / Barcode</th>
                        <th className="numeric">Tồn hệ thống</th>
                        <th className="numeric">Thực đếm</th>
                        <th className="numeric">Chênh lệch</th>
                        <th>Nhân viên và ghi chú</th>
                        <th>Trạng thái</th>
                        {canApprove && <th>Phê duyệt</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {stocktakes.map((row) => (
                        <tr key={row.id}>
                          <td><strong>{row.code}</strong></td>
                          <td>
                            <div><strong>{row.productName}</strong></div>
                            <small className="muted">{row.skuCode} · {row.barcode}</small>
                          </td>
                          <td className="numeric">{row.systemQuantity}</td>
                          <td className="numeric"><strong>{row.actualQuantity}</strong></td>
                          <td className={`numeric ${row.difference < 0 ? 'negative' : row.difference > 0 ? 'positive' : ''}`}>
                            {row.difference > 0 ? `+${row.difference}` : row.difference}
                          </td>
                          <td>
                            <div>{row.reportedByName}</div>
                            <small className="muted">{row.note || 'Không có ghi chú'}</small>
                          </td>
                          <td>
                            <span className="ui-status-badge">
                              {row.status === 'PENDING' ? 'Chờ duyệt' : row.status === 'APPROVED' ? 'Đã xác nhận' : 'Từ chối'}
                            </span>
                          </td>
                          {canApprove && (
                            <td>
                              {row.status === 'PENDING' ? (
                                <div style={{ display: 'flex', gap: 6 }}>
                                  <button
                                    type="button"
                                    className="ui-action-button action-approve"
                                    disabled={busyId === row.id}
                                    onClick={() => void handleReviewStocktake(row.id, 'APPROVED')}
                                  >
                                    Xác nhận
                                  </button>
                                  <button
                                    type="button"
                                    className="ui-action-button action-more"
                                    disabled={busyId === row.id}
                                    onClick={() => void handleReviewStocktake(row.id, 'REJECTED')}
                                  >
                                    Từ chối
                                  </button>
                                </div>
                              ) : (
                                <small className="muted">{row.reviewedByName || 'Đã xử lý'}</small>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : tab === 'incidents' ? (
              incidents.length === 0 ? (
                <p className="table-state">Chưa có báo cáo sự cố nào gửi từ Mobile App.</p>
              ) : (
                <div className="table-scroll">
                  <table className="suite-table">
                    <thead>
                      <tr>
                        <th>Mã / Loại</th>
                        <th>Nội dung sự cố</th>
                        <th>Ảnh thực tế</th>
                        <th>Người báo cáo</th>
                        <th>Trạng thái</th>
                        {canApprove && <th>Xử lý</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {incidents.map((inc) => (
                        <tr key={inc.id}>
                          <td>
                            <div><strong>{inc.code}</strong></div>
                            <small className="muted">{INCIDENT_TYPE_LABEL[inc.type] || inc.type}</small>
                          </td>
                          <td>
                            <div><strong>{inc.title}</strong></div>
                            <div style={{ fontSize: 12, color: '#566e6c', marginTop: 2 }}>{inc.description}</div>
                            {inc.relatedCode && <small className="muted">Đối tượng: {inc.relatedCode} {inc.relatedName ? `· ${inc.relatedName}` : ''}</small>}
                          </td>
                          <td>
                            {inc.imageUrl ? (
                              <img
                                src={inc.imageUrl}
                                alt={inc.title}
                                style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, border: '1px solid #d4eae5' }}
                              />
                            ) : (
                              <small className="muted">Không có ảnh</small>
                            )}
                          </td>
                          <td>
                            <div>{inc.reportedByName}</div>
                            <small className="muted">{new Date(inc.createdAt).toLocaleString('vi-VN')}</small>
                          </td>
                          <td>
                            <span className="ui-status-badge">
                              {inc.status === 'OPEN' ? 'Mới gửi' : inc.status === 'IN_PROGRESS' ? 'Đang xử lý' : 'Đã xử lý'}
                            </span>
                          </td>
                          {canApprove && (
                            <td>
                              {inc.status !== 'RESOLVED' ? (
                                <div style={{ display: 'flex', gap: 6 }}>
                                  {inc.status === 'OPEN' && (
                                    <button
                                      type="button"
                                      className="ui-action-button action-view"
                                      disabled={busyId === inc.id}
                                      onClick={() => void handleUpdateIncident(inc.id, 'IN_PROGRESS')}
                                    >
                                      Tiếp nhận
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="ui-action-button action-approve"
                                    disabled={busyId === inc.id}
                                    onClick={() => void handleUpdateIncident(inc.id, 'RESOLVED')}
                                  >
                                    Hoàn tất
                                  </button>
                                </div>
                              ) : (
                                <small className="muted">{inc.handledByName || 'Hoàn tất'}</small>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : (
              <div style={{ display: 'grid', gap: 16 }}>
                {/* Thanh bộ lọc & Thống kê Checklist 365 ngày trong năm */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                    padding: '14px 16px',
                    borderRadius: 12,
                    border: '1px solid #d4eae5',
                    background: '#f8fcfb',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                      <span>Năm:</span>
                      <select
                        value={selectedYear}
                        onChange={e => setSelectedYear(Number(e.target.value))}
                        style={{ minHeight: 36, padding: '4px 10px' }}
                      >
                        {[2026, 2025].map(y => (
                          <option key={y} value={y}>
                            Năm {y}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                      <span>Tháng:</span>
                      <select
                        value={selectedMonth}
                        onChange={e => setSelectedMonth(Number(e.target.value))}
                        style={{ minHeight: 36, padding: '4px 10px' }}
                      >
                        <option value={0}>Cả năm ({yearStats.totalDays} ngày)</option>
                        {Array.from({ length: 12 }, (_, idx) => idx + 1).map(m => (
                          <option key={m} value={m}>
                            Tháng {m}/{selectedYear}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                      <span>Trạng thái:</span>
                      <select
                        value={statusFilter}
                        onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
                        style={{ minHeight: 36, padding: '4px 10px' }}
                      >
                        <option value="ALL">Tất cả ngày</option>
                        <option value="MISSING">Ngày thiếu checklist (Đỏ)</option>
                        <option value="DONE">Đã hoàn thành đủ (Xanh)</option>
                        <option value="FUTURE">Chưa đến ngày</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      className="outline-button"
                      style={{ minHeight: 36, padding: '6px 12px' }}
                      onClick={() => void openDayChecklist(todayKey)}
                    >
                      Mở hôm nay ({todayKey.split('-').reverse().join('/')})
                    </button>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span
                      style={{
                        padding: '5px 11px',
                        borderRadius: 999,
                        background: '#fef2f2',
                        border: '1px solid #fca5a5',
                        color: '#dc2626',
                        fontWeight: 700,
                        fontSize: 12.5,
                      }}
                    >
                      Ngày thiếu: {yearStats.missing} ngày
                    </span>
                    <span
                      style={{
                        padding: '5px 11px',
                        borderRadius: 999,
                        background: '#ecfdf5',
                        border: '1px solid #86efac',
                        color: '#15803d',
                        fontWeight: 700,
                        fontSize: 12.5,
                      }}
                    >
                      Đã đủ 100%: {yearStats.done} ngày
                    </span>
                    <span
                      style={{
                        padding: '5px 11px',
                        borderRadius: 999,
                        background: '#f1f5f9',
                        border: '1px solid #cbd5e1',
                        color: '#475569',
                        fontWeight: 600,
                        fontSize: 12.5,
                      }}
                    >
                      Chưa đến: {yearStats.future} ngày
                    </span>
                  </div>
                </div>

                <div className="table-scroll" style={{ maxHeight: 560, border: '1px solid #dce9e6', borderRadius: 12 }}>
                  <table className="suite-table">
                    <thead>
                      <tr>
                        <th>Ngày trong năm</th>
                        <th>Tiến độ hoàn thành</th>
                        <th>Người thực hiện</th>
                        <th>Cập nhật gần nhất</th>
                        <th>Trạng thái</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredYearRows.map(day => (
                        <tr
                          key={day.dateKey}
                          onClick={() => void openDayChecklist(day.dateKey)}
                          style={{
                            cursor: 'pointer',
                            background: day.isMissing
                              ? '#fff5f5'
                              : day.isDone
                                ? '#f4fbf7'
                                : '#ffffff',
                          }}
                        >
                          <td style={{ borderLeft: day.isMissing ? '4px solid #dc2626' : day.isDone ? '4px solid #16a34a' : '4px solid transparent' }}>
                            <strong style={{ color: day.isMissing ? '#dc2626' : '#0f2928' }}>
                              {day.displayDate} ({day.weekday})
                            </strong>
                            {day.isToday && (
                              <span
                                style={{
                                  marginLeft: 8,
                                  padding: '2px 7px',
                                  borderRadius: 999,
                                  background: '#0d9488',
                                  color: '#ffffff',
                                  fontSize: 11,
                                  fontWeight: 700,
                                }}
                              >
                                Hôm nay
                              </span>
                            )}
                            <small className="muted" style={{ display: 'block' }}>
                              {day.total} đầu việc kiểm tra định kỳ
                            </small>
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <div style={{ width: 110, height: 8, borderRadius: 999, background: '#e5efec', overflow: 'hidden' }}>
                                <div
                                  style={{
                                    width: `${day.percent}%`,
                                    height: '100%',
                                    background: day.isDone ? '#16a34a' : day.isMissing ? '#dc2626' : '#94a3b8',
                                    borderRadius: 999,
                                  }}
                                />
                              </div>
                              <strong style={{ color: day.isMissing ? '#dc2626' : day.isDone ? '#15803d' : '#64748b' }}>
                                {day.completed}/{day.total} ({day.percent}%)
                              </strong>
                            </div>
                          </td>
                          <td>
                            {day.actors.length > 0 ? (
                              <strong>{day.actors.join(', ')}</strong>
                            ) : day.isMissing ? (
                              <span style={{ color: '#dc2626', fontWeight: 600 }}>Chưa thực hiện</span>
                            ) : (
                              <small className="muted">—</small>
                            )}
                          </td>
                          <td>
                            {day.latestAt ? new Date(day.latestAt).toLocaleString('vi-VN') : <small className="muted">—</small>}
                          </td>
                          <td>
                            {day.isFuture ? (
                              <span
                                style={{
                                  display: 'inline-block',
                                  padding: '4px 9px',
                                  borderRadius: 999,
                                  background: '#f1f5f9',
                                  color: '#64748b',
                                  fontWeight: 600,
                                  fontSize: 12,
                                }}
                              >
                                Chưa đến ngày
                              </span>
                            ) : day.isDone ? (
                              <span
                                style={{
                                  display: 'inline-block',
                                  padding: '4px 9px',
                                  borderRadius: 999,
                                  background: '#dcfce7',
                                  color: '#15803d',
                                  fontWeight: 700,
                                  fontSize: 12,
                                }}
                              >
                                ✓ Đã hoàn thành đủ
                              </span>
                            ) : (
                              <span
                                style={{
                                  display: 'inline-block',
                                  padding: '4px 9px',
                                  borderRadius: 999,
                                  background: '#fee2e2',
                                  border: '1px solid #fca5a5',
                                  color: '#dc2626',
                                  fontWeight: 700,
                                  fontSize: 12,
                                }}
                              >
                                Thiếu {day.total - day.completed}/{day.total} đầu việc
                              </span>
                            )}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="ui-action-button action-view"
                              onClick={(e) => {
                                e.stopPropagation();
                                void openDayChecklist(day.dateKey);
                              }}
                            >
                              Xem chi tiết
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Checklist Detail Modal */}
        {checklistModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Chi tiết checklist ngày"
            onClick={() => setChecklistModalOpen(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 400,
              background: 'rgba(15, 41, 40, 0.48)',
              backdropFilter: 'blur(3px)',
              display: 'grid',
              placeItems: 'center',
              padding: 20,
            }}
          >
            <div
              className="ui-modal-card"
              onClick={(e) => e.stopPropagation()}
              style={{
                width: 'min(760px, 100%)',
                maxHeight: '86vh',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                borderRadius: 16,
                background: '#ffffff',
                border: '1px solid #cce3de',
              }}
            >
              <header
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '16px 22px',
                  borderBottom: '1px solid #d4eae5',
                  background: 'linear-gradient(90deg, #ecfaf7 0%, #ffffff 100%)',
                }}
              >
                <div>
                  <h2 style={{ margin: 0, fontSize: 18, color: '#0f2928' }}>
                    {checklist ? `Chi tiết Checklist ngày ${checklist.dateKey.split('-').reverse().join('/')}` : 'Đang tải checklist…'}
                  </h2>
                  {checklist && (
                    <p style={{ margin: '4px 0 0', fontSize: 13, color: '#566e6c' }}>
                      Hoàn thành {checklist.summary.completed}/{checklist.summary.total} đầu việc ({checklist.summary.percent}%) · Bấm vào ô kiểm để đánh dấu hoàn thành
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Đóng"
                  onClick={() => setChecklistModalOpen(false)}
                >
                  ×
                </button>
              </header>

              <div style={{ padding: '18px 22px', overflowY: 'auto', display: 'grid', gap: 10 }}>
                {checklistLoading || !checklist ? (
                  <p className="table-state" style={{ margin: 0 }}>Đang tải danh sách đầu việc…</p>
                ) : (
                  checklist.items.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => void handleToggleChecklistItem(item)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 14,
                        padding: '13px 16px',
                        borderRadius: 12,
                        border: `1px solid ${item.completed ? '#86efac' : '#fecaca'}`,
                        background: item.completed ? '#f0fdf4' : '#fff5f5',
                        cursor: togglingId ? 'wait' : 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flex: 1, minWidth: 0 }}>
                        <input
                          type="checkbox"
                          checked={item.completed}
                          disabled={togglingId === item.id}
                          onChange={() => {}}
                          style={{ width: 18, height: 18, marginTop: 2, accentColor: '#16a34a', flexShrink: 0 }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                            <span className="ui-status-badge">{item.category}</span>
                            <strong style={{ fontSize: 14, color: '#0f2928' }}>{item.title.replaceAll(' & ', ' và ')}</strong>
                          </div>
                          {item.description && (
                            <p style={{ margin: 0, fontSize: 12.5, color: '#475569' }}>{item.description}</p>
                          )}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div
                          style={{
                            fontSize: 12.5,
                            fontWeight: 700,
                            color: item.completed ? '#15803d' : '#dc2626',
                          }}
                        >
                          {item.completed ? '✓ Đã hoàn thành' : 'Thiếu · Chưa làm'}
                        </div>
                        {item.completed && (
                          <small className="muted" style={{ display: 'block', marginTop: 3 }}>
                            {item.completedByName}
                            {item.completedAt ? ` · ${new Date(item.completedAt).toLocaleString('vi-VN')}` : ''}
                          </small>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <footer
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  padding: '14px 22px',
                  borderTop: '1px solid #d4eae5',
                  background: '#f8fcfb',
                }}
              >
                <button
                  type="button"
                  className="outline-button"
                  onClick={() => setChecklistModalOpen(false)}
                  style={{ minWidth: 96 }}
                >
                  Đóng
                </button>
              </footer>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
