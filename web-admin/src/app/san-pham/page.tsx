'use client';
import { TableState } from '../../components/ui/table-state';
import { CategoryBadge, ProductGallery, ProductImagePicker } from '../../components/products/category-badge';
import { categoryTheme } from '../../lib/category-theme';
import { useStockReceiptRefresh } from '../../lib/use-stock-receipt-refresh';
import { ForecastAlertBadge, ForecastShortageBanner, useForecastShortages, type ForecastAlert } from '../../components/forecast-shortage-alert';
import { Fragment, useEffect, useState } from 'react';
import Link from 'next/link';
import { Icon } from '../../components/ui/icon';
import { useAuth } from '../../components/auth-provider';
import { CurrencyInput } from '../../components/ui/currency-input';
import { ActionButton, ActionLink } from '../../components/ui/action-button';
import { StatusBadge } from '../../components/ui/status-badge';
import { TabBar } from '../../components/ui/tab-bar';
import { useToast } from '../../components/ui/toast-provider';
import { errorMessage } from '../../lib/auth-api';
import ExcelJS from 'exceljs';
import * as productsApi from '../../lib/products-api';
import { downloadProductsExcelWithImages } from '../../lib/excel-export';

type ExcelImportRow = {
  rowNumber: number;
  name: string;
  barcode: string;
  categoryName: string;
  categoryId: string;
  unit: string;
  costPrice: number;
  sellingPrice: number;
  status: 'READY' | 'IMPORTED' | 'ERROR';
  message: string;
};

const money = (value: number) => new Intl.NumberFormat('vi-VN').format(value) + ' đ';
type Modal = 'create' | 'edit' | null;
type DetailTab = 'info' | 'description' | 'ledger' | 'stock';
const fileToDataUrl = async (file: File) => {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/webp', 0.78);
};

const UNIT_OPTIONS = ['Hộp', 'Gói', 'Chai', 'Cái', 'Lon', 'Túi', 'Lốc', 'Thùng', 'Kg', 'Gram', 'Lít', 'ml', 'Bộ', 'Quyển'];

function CompactDropdown({ label, value, placeholder, options, onChange }: { label: string; value: string; placeholder: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const selected = options.find(option => option.value === value)?.label;
  return <div className="compact-select" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}>
    <button type="button" className="compact-select-trigger" role="combobox" aria-label={label} aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen(current => !current)}>
      <span className={selected ? '' : 'placeholder'}>{selected ?? placeholder}</span><Icon name="chevron" size={15}/>
    </button>
    {open && <div className="compact-select-menu" role="listbox" aria-label={label}>{options.map(option => <button type="button" role="option" aria-selected={value === option.value} className={value === option.value ? 'selected' : ''} key={option.value} onClick={() => { onChange(option.value); setOpen(false); }}>{option.label}</button>)}</div>}
  </div>;
}

function ProductDetails({ product, forecastAlert, loading, canManage, onEdit, onClose }: { product: productsApi.Product; forecastAlert?: ForecastAlert; loading: boolean; canManage: boolean; onEdit: () => void; onClose: () => void }) {
  const sku = product.skus[0];
  const costPrice = sku?.costPrice ?? 0;
  const sellingPrice = sku?.sellingPrice ?? 0;
  const profit = sellingPrice - costPrice;
  const margin = sellingPrice > 0 ? (profit / sellingPrice) * 100 : 0;
  const stock = product.availableStock ?? 0;
  const conversionText = product.baseUnit && product.unitsPerUnit > 1 ? `1 ${product.unit} = ${product.unitsPerUnit} ${product.baseUnit}` : `Bán trực tiếp theo ${product.unit}`;
  return <section className="product-inline-detail">
    {loading ? <p className="muted">Đang tải thông tin…</p> : <>
      <div className="product-view-summary">
        <div className="product-view-media">
          {product.imageUrl ? <img src={product.imageUrl} alt={product.name}/> : <div className="product-thumb">{product.name.slice(0,1)}</div>}
        </div>
        <div className="product-view-headline">
          <div className="product-view-eyebrow">
            <span className="product-code-pill">MÃ SP: {product.code}</span>
            <CategoryBadge category={product.category}/>
            <StatusBadge tone={product.active ? 'green' : 'red'}>{product.active ? 'Đang kinh doanh' : 'Ngừng kinh doanh'}</StatusBadge>
            <StatusBadge tone={stock > 0 ? 'cyan' : 'amber'}>{stock > 0 ? `Còn ${stock} ${product.unit}` : 'Hết hàng'}</StatusBadge>
          </div>
          <h3>{product.name}</h3>
          <p className="product-view-sub">Đơn vị tính: <strong>{product.unit}</strong> · {conversionText} · Barcode: <strong>{sku?.barcode || 'Chưa có'}</strong></p>
        </div>
      </div>
      <div className="product-detail-fields">
        <div className="detail-metric-box"><small>Giá bán niêm yết</small><strong>{money(sellingPrice)}</strong><span>Giá bán lẻ tại quầy POS</span></div>
        <div className="detail-metric-box"><small>Giá vốn nhập</small><strong>{money(costPrice)}</strong><span>Lãi gộp: {money(profit)} / {product.unit}</span></div>
        <div className="detail-metric-box"><small>Biên lợi nhuận</small><strong>{margin.toFixed(1)}%</strong><span>{margin >= 15 ? 'Hiệu quả sinh lời tốt' : 'Biên lợi nhuận tiêu chuẩn'}</span></div>
        <div className="detail-metric-box"><small>Tồn kho khả dụng</small><strong>{stock} {product.unit}</strong><span>{stock > 0 ? 'Sẵn sàng xuất bán' : 'Cần lập đơn nhập bổ sung'}</span></div>
        <div className="detail-metric-box"><small>Mã sản phẩm và Barcode</small><strong>{product.code}</strong><span>Barcode: {sku?.barcode || 'Chưa gán'}</span></div>
        <div className="detail-metric-box"><small>Danh mục và quy cách</small><strong>{product.category.name}</strong><span>{conversionText}</span></div>
      </div>
      <div className="product-forecast-strip">
        <div>
          <strong>
            Dự báo nhu cầu và khuyến nghị tồn kho (14 ngày tới): {forecastAlert ? `Cần nhập bù ${forecastAlert.shortageQuantity} ${product.unit} tại ${forecastAlert.storeName}` : 'Đủ tồn kho an toàn theo sức mua dự báo'}
          </strong>
          <span>
            {forecastAlert
              ? `Dự báo nhu cầu: ${forecastAlert.predictedQuantity} ${product.unit} · Tồn an toàn: ${forecastAlert.safetyStock} ${product.unit} · Khả dụng: ${forecastAlert.available} ${product.unit}`
              : `Tồn khả dụng hiện tại (${stock} ${product.unit}) đáp ứng tốt nhu cầu bán dự kiến trong 14 ngày tới.`}
          </span>
        </div>
        <Link className="outline-button" href={`/du-bao-nhu-cau?q=${encodeURIComponent(product.code)}`}>
          Xem dự báo →
        </Link>
      </div>
    </>}
    <footer>
      <Link className="primary-button" href={`/san-pham/${product.id}`}>Xem chi tiết và quy cách</Link>
      <Link className="outline-button" href={`/ton-kho?q=${encodeURIComponent(product.code)}`}>Xem tồn kho</Link>
      {canManage && <button className="outline-button product-edit-btn" type="button" onClick={onEdit}>Chỉnh sửa</button>}
      <button className="outline-button" type="button" onClick={onClose}>Đóng</button>
    </footer>
  </section>;
}

function ProductUnitFields({ product }: { product: productsApi.Product | null }) {
  const hasConversion = !!product?.baseUnit && product.unitsPerUnit > 1;
  const [baseUnit, setBaseUnit] = useState(product ? (hasConversion ? product.baseUnit! : product.unit) : '');
  const [hasPackage, setHasPackage] = useState(hasConversion);
  const [packageUnit, setPackageUnit] = useState(hasConversion ? product!.unit : '');
  const [factor, setFactor] = useState(hasConversion ? String(product!.unitsPerUnit) : '');
  const [customBase, setCustomBase] = useState(baseUnit && !UNIT_OPTIONS.includes(baseUnit) ? baseUnit : '');
  const [customPackage, setCustomPackage] = useState(packageUnit && !UNIT_OPTIONS.includes(packageUnit) ? packageUnit : '');
  const [baseCustomMode, setBaseCustomMode] = useState(!!(baseUnit && !UNIT_OPTIONS.includes(baseUnit)));
  const [packageCustomMode, setPackageCustomMode] = useState(!!(packageUnit && !UNIT_OPTIONS.includes(packageUnit)));
  const resolvedBase = customBase || baseUnit;
  const resolvedPackage = customPackage || packageUnit;
  const baseChoice = baseCustomMode ? '__custom' : baseUnit;
  const packageChoice = packageCustomMode ? '__custom' : packageUnit;
  return <>
    <label>Đơn vị nhỏ nhất<CompactDropdown label="Đơn vị nhỏ nhất" value={baseChoice} placeholder="Chọn đơn vị" options={[...UNIT_OPTIONS.map(unit => ({ value: unit, label: unit })), { value: '__custom', label: 'Khác…' }]} onChange={value => { const custom = value === '__custom'; setBaseCustomMode(custom); setCustomBase(''); setBaseUnit(custom ? '' : value); }}/>{baseCustomMode && <input aria-label="Nhập đơn vị nhỏ nhất" value={customBase} onChange={event => setCustomBase(event.target.value)} placeholder="Nhập đơn vị" maxLength={30} required/>}<small>Đơn vị nhỏ nhất để đếm tồn và bán lẻ, như hộp, gói, chai hoặc cái. Không quy đổi thì chọn đơn vị dùng trực tiếp.</small></label>
    <div className="full unit-conversion-toggle"><label><input type="checkbox" checked={hasPackage} onChange={event => setHasPackage(event.target.checked)}/> Sản phẩm có quy cách đóng gói cần quy đổi</label><small>Chỉ bật khi nhập theo thùng/lốc nhưng quản lý hoặc bán theo đơn vị nhỏ hơn.</small></div>
    {hasPackage && <div className="full unit-conversion-fields"><label>Đơn vị đóng gói<CompactDropdown label="Đơn vị đóng gói" value={packageChoice} placeholder="Chọn đơn vị đóng gói" options={[...UNIT_OPTIONS.map(unit => ({ value: unit, label: unit })), { value: '__custom', label: 'Khác…' }]} onChange={value => { const custom = value === '__custom'; setPackageCustomMode(custom); setCustomPackage(''); setPackageUnit(custom ? '' : value); }}/>{packageCustomMode && <input aria-label="Nhập đơn vị đóng gói" value={customPackage} onChange={event => setCustomPackage(event.target.value)} placeholder="Nhập đơn vị" maxLength={30} required/>}</label><label>Số {resolvedBase || 'đơn vị nhỏ'} trong 1 {resolvedPackage || 'đơn vị đóng gói'}<input type="number" min="2" max="100000" step="1" value={factor} onChange={event => setFactor(event.target.value)} required/></label><p className="unit-conversion-summary">{resolvedBase && resolvedPackage && factor ? `1 ${resolvedPackage} = ${factor} ${resolvedBase}` : 'Nhập số lượng để xem quy đổi, ví dụ: 1 Thùng = 24 Hộp.'}</p></div>}
    <input type="hidden" name="unit" value={hasPackage ? resolvedPackage : resolvedBase}/><input type="hidden" name="baseUnit" value={hasPackage ? resolvedBase : ''}/><input type="hidden" name="unitsPerUnit" value={hasPackage ? factor : '1'}/>
  </>;
}

export default function Products() {
  const { showToast, confirmAction } = useToast();
  const { user } = useAuth();
  const forecastAlerts = useForecastShortages();
  const [forecastOnly, setForecastOnly] = useState(false);
  const forecastKey = forecastAlerts.items.map(item => item.productId).sort().join(',');
  const canManage = !!user && (user.permissions.includes('products.manage') || user.permissions.includes('*'));
  const canManageCategories = !!user && (user.permissions.includes('categories.manage') || user.permissions.includes('*'));
  const [result, setResult] = useState<productsApi.ProductList>({ items: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 1 }, summary: { total: 0, active: 0, inactive: 0 } });
  const [categories, setCategories] = useState<productsApi.Category[]>([]);
  const [query, setQuery] = useState('');
  useEffect(() => { setQuery(new URLSearchParams(window.location.search).get('q') ?? ''); }, []);
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState<'all' | 'true' | 'false'>('all');
  const [stockStatus, setStockStatus] = useState<'all' | 'IN_STOCK' | 'OUT_OF_STOCK'>('all');
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<Modal>(null);
  const [display, setDisplay] = useState<'table' | 'gallery'>('table');
  const [selected, setSelected] = useState<productsApi.Product | null>(null);
  const [nextCode, setNextCode] = useState('');
  const [viewing, setViewing] = useState<productsApi.Product | null>(null);
  const [viewLoading, setViewLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>('info');
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importRows, setImportRows] = useState<ExcelImportRow[]>([]);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [checkingFields, setCheckingFields] = useState<Record<string, boolean>>({});
  const [categoryModal, setCategoryModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState<productsApi.Category | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const notify = (message: string) => showToast(message);
  const load = async () => {
    setLoading(true); setError('');
    try {
      const filters = { q: query.trim() || undefined, active: status, stockStatus, categoryId: categoryId || undefined };
      if (!forecastOnly) setResult(await productsApi.getProducts({ ...filters, page, pageSize: 20 }));
      else {
        const first = await productsApi.getProducts({ ...filters, page: 1, pageSize: 100 });
        const rest = await Promise.all(Array.from({ length: first.pagination.totalPages - 1 }, (_, index) => productsApi.getProducts({ ...filters, page: index + 2, pageSize: 100 })));
        const ids = new Set(forecastKey.split(',').filter(Boolean));
        const rows = [first, ...rest].flatMap(result => result.items).filter(item => ids.has(item.id));
        setResult({ ...first, items: rows.slice((page - 1) * 20, page * 20), pagination: { page, pageSize: 20, total: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / 20)) } });
      }
    }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setLoading(false); }
  };

  const loadCategories = async () => {
    try { setCategories(await productsApi.getCategories('all')); }
    catch (reason) { setError(errorMessage(reason)); }
  };
  useStockReceiptRefresh(() => { if (page !== 1) setPage(1); else void load(); });
  useEffect(() => { loadCategories(); }, []);
  useEffect(() => { const timer = window.setTimeout(load, 120); return () => window.clearTimeout(timer); }, [query, categoryId, status, stockStatus, page, forecastOnly, forecastOnly ? forecastKey : '']);
  useEffect(() => { setPage(1); }, [query, categoryId, status, stockStatus]);

  const open = (type: Exclude<Modal, null>, product: productsApi.Product | null = null) => {
    setSelected(product); setError(''); setFieldErrors({}); setModal(type);
    if (type === 'create') {
      setNextCode('');
      productsApi.getNextProductCode().then(setNextCode).catch(reason => setError(errorMessage(reason)));
    }
  };
  const checkField = async (field: 'code' | 'barcode', value: string) => {
    const normalized = value.trim().toUpperCase();
    if (!normalized) { setFieldErrors(old => ({ ...old, [field]: '' })); return; }
    setCheckingFields(old => ({ ...old, [field]: true }));
    try {
      const result = await productsApi.checkProductAvailability({ [field]: normalized, ...(field === 'code' && !selected ? { sku: normalized } : {}), ...(selected ? { excludeProductId: selected.id, excludeSkuId: selected.skus[0]?.id } : {}) });
      const available = field === 'code' ? result.codeAvailable && (selected || result.skuAvailable) : result.barcodeAvailable;
      setFieldErrors(old => ({ ...old, [field]: available ? '' : field === 'code' ? 'Mã này đã được sử dụng. Hãy chọn mã sản phẩm khác.' : 'Barcode này đã được gán cho sản phẩm khác.' }));
    } catch (reason) { setFieldErrors(old => ({ ...old, [field]: errorMessage(reason) })); }
    finally { setCheckingFields(old => ({ ...old, [field]: false })); }
  };
  const showProduct = async (product: productsApi.Product) => {
    if (viewing?.id === product.id) { setViewing(null); return; }
    setViewing(product); setDetailTab('info'); setViewLoading(true);
    try {
      const detail = await productsApi.getProduct(product.id);
      setViewing({ ...detail, availableStock: detail.availableStock ?? product.availableStock });
    }
    catch (reason) { setViewing(null); setError(errorMessage(reason)); }
    finally { setViewLoading(false); }
  };
  const exportProducts = async () => {
    const columns = [
      ['Mã sản phẩm', (p: productsApi.Product) => p.code],
      ['Tên sản phẩm', (p: productsApi.Product) => p.name],
      ['Danh mục', (p: productsApi.Product) => p.category.name],
      ['Đơn vị', (p: productsApi.Product) => p.unit],
      ['Tồn kho', (p: productsApi.Product) => p.availableStock ?? 0],
      ['Giá vốn', (p: productsApi.Product) => p.skus[0]?.costPrice ?? 0],
      ['Giá bán', (p: productsApi.Product) => p.skus[0]?.sellingPrice ?? 0],
      ['Barcode', (p: productsApi.Product) => p.skus[0]?.barcode ?? ''],
      ['Trạng thái', (p: productsApi.Product) => p.active ? 'Đang kinh doanh' : 'Ngừng kinh doanh'],
    ] as const;
    const includeImageColumn = Boolean(document.querySelector<HTMLInputElement>('[data-export-image]:checked'));
    const selectedColumns = Array.from(document.querySelectorAll<HTMLInputElement>('[data-export-field]:checked')).map(input => Number(input.value));
    const firstPage = await productsApi.getProducts({ q: query.trim() || undefined, active: status, categoryId: categoryId || undefined, page: 1, pageSize: 100 });
    const allProducts = [...firstPage.items];
    for (let nextPage = 2; nextPage <= firstPage.pagination.totalPages; nextPage += 1) {
      const next = await productsApi.getProducts({ q: query.trim() || undefined, active: status, categoryId: categoryId || undefined, page: nextPage, pageSize: 100 });
      allProducts.push(...next.items);
    }
    await downloadProductsExcelWithImages({
      title: 'DANH SÁCH SẢN PHẨM FRESHMART',
      headers: selectedColumns.map(index => columns[index]![0]),
      includeImageColumn,
      rows: allProducts.map(product => ({
        imageUrl: product.imageUrl,
        productName: product.name,
        values: selectedColumns.map(index => columns[index]![1](product)),
      })),
      filename: 'danh-sach-san-pham.xlsx',
    });
    setExportOpen(false);
  };

  const downloadImportTemplate = async () => {
    const activeCats = categories.filter(c => c.active);
    const firstCat = activeCats[0]?.name ?? 'Đồ uống';
    const secondCat = activeCats[1]?.name ?? firstCat;
    const seedSuffix = String(Date.now()).slice(-5);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'FreshMart';
    const sheet = workbook.addWorksheet('San pham');
    sheet.columns = [
      { header: 'Tên sản phẩm *', key: 'name', width: 34 },
      { header: 'Barcode (8-14 số) *', key: 'barcode', width: 22 },
      { header: 'Danh mục *', key: 'category', width: 24 },
      { header: 'Đơn vị tính *', key: 'unit', width: 16 },
      { header: 'Giá vốn (VND) *', key: 'costPrice', width: 18 },
      { header: 'Giá bán (VND) *', key: 'sellingPrice', width: 18 },
    ];
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D9488' } };
    sheet.addRow({
      name: 'Trà Ô Long Không Đường 450ml',
      barcode: `8938509${seedSuffix}1`,
      category: firstCat,
      unit: 'Chai',
      costPrice: 8500,
      sellingPrice: 12000,
    });
    sheet.addRow({
      name: 'Bánh Gạo Giòn Vị Rong Biển 150g',
      barcode: `8938509${seedSuffix}2`,
      category: secondCat,
      unit: 'Gói',
      costPrice: 16000,
      sellingPrice: 23000,
    });

    const guide = workbook.addWorksheet('Huong dan va Danh muc');
    guide.columns = [
      { header: 'Danh mục hợp lệ trong hệ thống', key: 'cat', width: 32 },
      { header: 'Đơn vị tính gợi ý', key: 'unit', width: 20 },
      { header: 'Lưu ý khi nhập file', key: 'note', width: 58 },
    ];
    guide.getRow(1).font = { bold: true };
    const maxLen = Math.max(activeCats.length, UNIT_OPTIONS.length, 3);
    const notes = [
      'Mã sản phẩm và mã SKU được hệ thống tự động cấp tăng dần (100045, 100046...).',
      'Barcode gồm 8 đến 14 chữ số và không trùng với sản phẩm đã có.',
      'Tên danh mục cần khớp với cột "Danh mục hợp lệ trong hệ thống" bên trái.',
    ];
    for (let i = 0; i < maxLen; i += 1) {
      guide.addRow({
        cat: activeCats[i]?.name ?? '',
        unit: UNIT_OPTIONS[i] ?? '',
        note: notes[i] ?? '',
      });
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mau-nhap-san-pham-freshmart.xlsx';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const parseImportExcel = async (file: File) => {
    setImportBusy(true);
    setImportError('');
    try {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await file.arrayBuffer());
      const sheet = workbook.worksheets[0];
      if (!sheet) throw new Error('File Excel không có sheet dữ liệu.');

      const activeCats = categories.filter(c => c.active);
      const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').trim().toLowerCase();
      const parsed: ExcelImportRow[] = [];
      const seenBarcodes = new Set<string>();

      sheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const cellText = (col: number) => {
          const v = row.getCell(col).value;
          if (v === null || v === undefined) return '';
          if (typeof v === 'object' && 'text' in v) return String(v.text).trim();
          if (typeof v === 'object' && 'result' in v) return String(v.result ?? '').trim();
          return String(v).trim();
        };
        const name = cellText(1);
        const barcode = cellText(2).replace(/\s+/g, '');
        const categoryName = cellText(3);
        const unit = cellText(4) || 'Cái';
        const costPrice = Number(cellText(5).replace(/[^\d.-]/g, '')) || 0;
        const sellingPrice = Number(cellText(6).replace(/[^\d.-]/g, '')) || 0;
        if (!name && !barcode && !categoryName) return;

        const matchedCat =
          activeCats.find(c => normalize(c.name) === normalize(categoryName) || normalize(c.code) === normalize(categoryName)) ??
          null;

        let err = '';
        if (!name) err = 'Thiếu tên sản phẩm.';
        else if (!/^[0-9]{8,14}$/.test(barcode)) err = 'Barcode phải gồm 8–14 chữ số.';
        else if (seenBarcodes.has(barcode)) err = 'Trùng barcode ngay trong file Excel.';
        else if (!matchedCat) err = `Danh mục "${categoryName || 'trống'}" chưa khớp danh mục đang hoạt động.`;
        else if (sellingPrice <= 0) err = 'Giá bán phải lớn hơn 0.';
        else if (costPrice < 0) err = 'Giá vốn không hợp lệ.';

        if (barcode) seenBarcodes.add(barcode);
        parsed.push({
          rowNumber,
          name,
          barcode,
          categoryName: matchedCat?.name ?? categoryName,
          categoryId: matchedCat?.id ?? '',
          unit,
          costPrice,
          sellingPrice,
          status: err ? 'ERROR' : 'READY',
          message: err || 'Hợp lệ · sẵn sàng nhập',
        });
      });

      if (!parsed.length) throw new Error('Không tìm thấy dòng sản phẩm nào trong file Excel.');
      setImportRows(parsed);
    } catch (reason) {
      setImportError(errorMessage(reason));
    } finally {
      setImportBusy(false);
    }
  };

  const submitImportRows = async () => {
    const readyRows = importRows.filter(r => r.status === 'READY');
    if (!readyRows.length) return;
    setImportBusy(true);
    setImportError('');
    let createdCount = 0;
    const nextRows = [...importRows];
    for (let i = 0; i < nextRows.length; i += 1) {
      const row = nextRows[i]!;
      if (row.status !== 'READY') continue;
      try {
        const created = await productsApi.createProduct({
          name: row.name,
          unit: row.unit,
          baseUnit: null,
          unitsPerUnit: 1,
          categoryId: row.categoryId,
          sku: {
            barcode: row.barcode,
            costPrice: row.costPrice,
            sellingPrice: row.sellingPrice,
          },
        });
        nextRows[i] = { ...row, status: 'IMPORTED', message: `Đã tạo · Mã SP ${created.code}` };
        createdCount += 1;
      } catch (reason) {
        nextRows[i] = { ...row, status: 'ERROR', message: errorMessage(reason) };
      }
      setImportRows([...nextRows]);
    }
    setImportBusy(false);
    if (createdCount > 0) {
      notify(`Đã tải lên thành công ${createdCount} sản phẩm từ Excel.`);
      await load();
    }
  };
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError('');
    try {
      const data = new FormData(event.currentTarget);
      const form = event.currentTarget;
      const skuCode = selected?.skus[0]?.code;
      const availability = await productsApi.checkProductAvailability({ ...(skuCode ? { sku: skuCode } : {}), barcode: String(data.get('barcode')).trim(), ...(selected ? { excludeProductId: selected.id, excludeSkuId: selected.skus[0]?.id } : {}) });
      const nextErrors = { barcode: availability.barcodeAvailable ? '' : 'Barcode này đã được gán cho sản phẩm khác.' };
      setFieldErrors(nextErrors);
      const firstInvalid = (Object.keys(nextErrors) as Array<keyof typeof nextErrors>).find(key => nextErrors[key]);
      if (firstInvalid) { form.querySelector<HTMLInputElement>(`[name="${firstInvalid}"]`)?.focus(); throw new Error('Vui lòng sửa các ô được đánh dấu trước khi lưu.'); }
      const image = data.get('image') as File | null;
      if (image?.size && image.size > 5 * 1024 * 1024) throw new Error('Ảnh sản phẩm không được vượt quá 5 MB.');
      const imageDataUrl = image?.size ? await fileToDataUrl(image) : undefined;
      const common = {
        name: String(data.get('name')), unit: String(data.get('unit')), baseUnit: String(data.get('baseUnit') || '') || null, unitsPerUnit: Number(data.get('unitsPerUnit') || 1), categoryId: String(data.get('categoryId')),
        ...(imageDataUrl ? { imageDataUrl } : {}),
        sku: { barcode: String(data.get('barcode')), sellingPrice: Number(data.get('sellingPrice')), costPrice: Number(data.get('costPrice')) },
      };
      let savedCode: string | undefined;
      if (selected) await productsApi.updateProduct(selected.id, { ...common, removeImage: data.get('removeImage') === 'true', sku: { ...common.sku, code: selected.skus[0]!.code, id: selected.skus[0]!.id } });
      else savedCode = (await productsApi.createProduct(common)).code;
      setModal(null); notify(selected ? 'Đã cập nhật sản phẩm và ảnh.' : `Đã thêm sản phẩm. Mã sản phẩm: ${savedCode}.`); await load();
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setSaving(false); }
  };

  const changeStatus = async (product: productsApi.Product) => {
    const next = !product.active;
    const sku = product.skus[0];
    if (!await confirmAction(next ? `Bạn muốn mở lại sản phẩm “${product.name}” để tiếp tục bán?` : `Sản phẩm “${product.name}” sẽ không còn xuất hiện để bán tại POS. Bạn có thể mở lại sau.`, {
      title: next ? 'Xác nhận mở kinh doanh' : 'Xác nhận ngừng kinh doanh',
      imageUrl: product.imageUrl,
      imageFallback: product.name.slice(0, 1).toLocaleUpperCase('vi'),
      details: [`Mã sản phẩm: ${product.code}`, `Danh mục: ${product.category.name}`, `Đơn vị: ${product.unit}`, `Giá bán: ${money(sku?.sellingPrice ?? 0)}`, `Trạng thái hiện tại: ${product.active ? 'Đang kinh doanh' : 'Đã ngừng'}`],
    })) return;
    try { await productsApi.setProductStatus(product.id, next); notify(next ? 'Đã mở lại kinh doanh.' : 'Đã ngừng kinh doanh.'); await load(); }
    catch (reason) { setError(errorMessage(reason)); }
  };

  const saveCategory = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setError('');
    const form = event.currentTarget;
    try {
      const data = new FormData(form);
      const name = String(data.get('name'));
      const description = String(data.get('description')).trim() || null;
      if (editingCategory) await productsApi.updateCategory(editingCategory.id, { name, description });
      else await productsApi.createCategory({ code: String(data.get('code')).toUpperCase(), name, description });
      showToast(editingCategory ? 'Đã cập nhật danh mục.' : 'Đã thêm danh mục.');
      setEditingCategory(null);
      form.reset();
      await loadCategories();
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setSaving(false); }
  };

  const changeCategoryStatus = async (category: productsApi.Category) => {
    const next = !category.active;
    if (!await confirmAction(next ? `Mở lại danh mục “${category.name}”?` : `Ngừng danh mục “${category.name}”?`)) return;
    setError('');
    try {
      await productsApi.setCategoryStatus(category.id, next);
      showToast(next ? 'Đã mở lại danh mục.' : 'Đã ngừng danh mục.');
      if (categoryId === category.id && !next) setCategoryId('');
      if (editingCategory?.id === category.id) setEditingCategory(null);
      await loadCategories();
    } catch (reason) { setError(errorMessage(reason)); }
  };

  return <div className="suite-page products-page">
    <header className="suite-heading">
      <div><div className="breadcrumb">Hàng hóa <span>›</span> Sản phẩm</div><h1>Danh sách hàng hóa</h1><p>Danh mục, hình ảnh và giá bán của cửa hàng.</p></div>
      {(canManage || canManageCategories) && <div className="product-heading-actions">{canManage && <button className="outline-button" onClick={() => { setImportError(''); setImportRows([]); setImportOpen(true); }}>Nhập Excel</button>}<button className="outline-button" onClick={() => setExportOpen(true)}>Xuất file</button>{canManageCategories && <button className="outline-button" onClick={() => { setError(''); setEditingCategory(null); setCategoryModal(true); }}>Quản lý danh mục</button>}{canManage && <button className="primary-button" onClick={() => open('create')}>＋ Tạo mới</button>}</div>}
    </header>
    <ForecastShortageBanner {...forecastAlerts} filtered={forecastOnly} onFilter={() => { setPage(1); setForecastOnly(value => !value); }}/>
    <section className="suite-panel panel">
      <div className="suite-filters products-compact-toolbar">
        <label style={{ flex: '1 1 260px' }}>
          <Icon name="search"/>
          <input aria-label="Tìm hàng hóa" value={query} onChange={event => setQuery(event.target.value)} placeholder="Tìm mã sản phẩm, barcode hoặc tên..."/>
        </label>
        <div className="compact-filter-item">
          <strong>Nhóm hàng:</strong>
          <select aria-label="Lọc theo nhóm hàng" value={categoryId} onChange={event => setCategoryId(event.target.value)}>
            <option value="">Tất cả nhóm hàng</option>
            {categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          {canManageCategories && (
            <button type="button" onClick={() => { setError(''); setEditingCategory(null); setCategoryModal(true); }} style={{ padding: '3px 8px', borderRadius: 999, background: '#e6f9f6', border: '1px solid #99f6e4', color: '#0f766e', fontSize: 11.5, fontWeight: 700 }}>
              ＋ Nhóm
            </button>
          )}
        </div>
        <div className="compact-filter-item">
          <strong>Tồn kho:</strong>
          <select aria-label="Lọc còn hàng hoặc hết hàng" value={stockStatus} onChange={event => setStockStatus(event.target.value as typeof stockStatus)}>
            <option value="all">Tất cả số lượng</option>
            <option value="IN_STOCK">Còn hàng</option>
            <option value="OUT_OF_STOCK">Hết hàng</option>
          </select>
        </div>
        <div className="compact-filter-item">
          <strong>Trạng thái:</strong>
          <select aria-label="Lọc trạng thái kinh doanh" value={status} onChange={event => setStatus(event.target.value as typeof status)}>
            <option value="all">Tất cả</option>
            <option value="true">Đang bán</option>
            <option value="false">Ngừng bán</option>
          </select>
        </div>
        <button
          type="button"
          className="ai-quick-toggle"
          aria-pressed={forecastOnly}
          onClick={() => { setPage(1); setForecastOnly(v => !v); }}
          title="Lọc nhanh các mặt hàng sắp thiếu tồn cần nhập bổ sung"
        >
          Cần nhập bổ sung ({forecastAlerts.items.length})
        </button>
        <Link className="outline-button" href="/du-bao-nhu-cau" style={{ minHeight: 40, padding: '7px 12px', fontSize: 12.5 }}>
          Bảng dự báo nhu cầu
        </Link>
        {(query || categoryId || status !== 'all' || stockStatus !== 'all' || forecastOnly) && (
          <button type="button" className="outline-button" onClick={() => { setQuery(''); setCategoryId(''); setStatus('all'); setStockStatus('all'); setForecastOnly(false); }}>
            Xóa lọc
          </button>
        )}
      </div>
      <TabBar className="products-category-tabs" value={categoryId || 'all'} onChange={value => setCategoryId(value === 'all' ? '' : value)} label="Lọc sản phẩm theo danh mục" items={[{ value: 'all', label: <><Icon name="grid" size={16}/>Tất cả sản phẩm</>, style: categoryTheme().style, className: 'category-filter' }, ...categories.filter(item => item.active).map(item => ({ value: item.id, label: <><Icon name={categoryTheme(item).icon} size={16}/>{item.name}</>, style: categoryTheme(item).style, className: 'category-filter' }))]}/>
      {(query.trim() || categoryId || status !== 'all' || stockStatus !== 'all' || forecastOnly) && <div className="product-active-filters" style={{ padding: '8px 18px', borderBottom: '1px solid #e2ece9' }} aria-label="Điều kiện lọc đang áp dụng"><span>Đang lọc:</span>{query.trim() && <button type="button" onClick={() => setQuery('')} aria-label="Bỏ lọc từ khóa">Từ khóa: {query.trim()} <span aria-hidden="true">×</span></button>}{categoryId && <button type="button" onClick={() => setCategoryId('')} aria-label="Bỏ lọc nhóm hàng">{categories.find(item => item.id === categoryId)?.name ?? 'Nhóm hàng'} <span aria-hidden="true">×</span></button>}{stockStatus !== 'all' && <button type="button" onClick={() => setStockStatus('all')} aria-label="Bỏ lọc tồn kho">{stockStatus === 'IN_STOCK' ? 'Còn hàng' : 'Hết hàng'} <span aria-hidden="true">×</span></button>}{status !== 'all' && <button type="button" onClick={() => setStatus('all')} aria-label="Bỏ lọc trạng thái kinh doanh">{status === 'true' ? 'Đang kinh doanh' : 'Ngừng kinh doanh'} <span aria-hidden="true">×</span></button>}{forecastOnly && <button type="button" onClick={() => setForecastOnly(false)} aria-label="Bỏ lọc hàng cần nhập bổ sung">Cần nhập bổ sung <span aria-hidden="true">×</span></button>}</div>}
      {error && !modal && <div className="ui-error" role="alert">{error} <button onClick={load}>Thử lại</button></div>}
      <div className="catalog-viewbar"><span>{result.pagination.total} sản phẩm · {categories.filter(item => item.active).length} danh mục đang dùng · Bấm vào dòng sản phẩm để xem chi tiết và dự báo tồn kho</span><div role="group" aria-label="Cách xem hàng hóa"><button type="button" aria-pressed={display === 'table'} onClick={() => setDisplay('table')}><Icon name="menu" size={16}/>Danh sách</button><button type="button" aria-pressed={display === 'gallery'} onClick={() => setDisplay('gallery')}><Icon name="grid" size={16}/>Hình ảnh</button></div></div>
      {display === 'gallery' && (loading ? <TableState loading message="Đang tải sản phẩm…"/> : result.items.length ? <><ProductGallery items={result.items} onOpen={showProduct}/>{viewing && <section className="gallery-detail"><ProductDetails product={viewing} forecastAlert={forecastAlerts.items.find(item => item.productId === viewing.id)} loading={viewLoading} canManage={canManage} onEdit={() => open('edit',viewing)} onClose={() => setViewing(null)}/></section>}</> : <TableState message="Không có sản phẩm phù hợp."/>)}
      <div className="table-scroll" hidden={display !== 'table'} suppressHydrationWarning><table><thead><tr><th>Mã SP</th><th>Barcode</th><th>Tên sản phẩm</th><th>Danh mục</th><th>ĐVT</th><th className="numeric">Tồn kho</th><th className="numeric">Giá vốn</th><th className="numeric">Giá bán</th><th className="numeric">Biên LN</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>
        {loading && result.items.length === 0 ? <tr><td colSpan={11}><TableState message="Đang tải dữ liệu sản phẩm…" loading/></td></tr> : result.items.length === 0 ? <tr><td colSpan={11}><TableState message="Không có sản phẩm phù hợp."/></td></tr> : result.items.map(product => {
          const sku = product.skus[0];
          const margin = sku?.sellingPrice ? (sku.sellingPrice - sku.costPrice) / sku.sellingPrice * 100 : 0;
          return <Fragment key={product.id}><tr className={`product-row-clickable ${viewing?.id===product.id?'product-row-selected':''}`} role="button" tabIndex={0} onClick={() => showProduct(product)} onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); showProduct(product); } }} title="Bấm để xem chi tiết sản phẩm và dự báo tồn kho">
            <td><code>{product.code}</code></td><td>{sku?.barcode ?? '—'}</td>
            <td><div className="product-name-cell"><div className="product-thumb">{product.imageUrl ? <img src={product.imageUrl} alt=""/> : <span>{product.name.charAt(0)}</span>}</div><div className="product-name-copy"><strong>{product.name}</strong>{forecastAlerts.items.filter(item => item.productId === product.id).slice(0, 1).map(item => <ForecastAlertBadge key={`${item.storeId}-${item.skuId}`} item={item}/>)}</div></div></td>
            <td><CategoryBadge category={product.category}/></td><td><strong>{product.unit}</strong>{product.baseUnit && product.unitsPerUnit > 1 && <small>1 {product.unit} = {product.unitsPerUnit} {product.baseUnit}</small>}</td><td className="numeric"><strong>{product.availableStock ?? 0}</strong><small>{(product.availableStock ?? 0) > 0 ? 'Còn hàng' : 'Hết hàng'}</small></td>
            <td className="numeric">{money(sku?.costPrice ?? 0)}</td><td className="numeric"><strong>{money(sku?.sellingPrice ?? 0)}</strong></td><td className="numeric"><strong className="positive">{margin.toFixed(1)}%</strong></td>
            <td><StatusBadge tone={product.active ? 'green' : 'red'}>{product.active ? 'Đang kinh doanh' : 'Ngừng kinh doanh'}</StatusBadge></td>
            <td onClick={event => event.stopPropagation()}><div className="row-actions"><ActionLink tone="view" href={`/san-pham/${product.id}`}>Chi tiết</ActionLink>{canManage && <><ActionButton tone="edit" onClick={() => open('edit', product)}>Sửa</ActionButton><ActionButton tone={product.active ? 'danger' : 'approve'} onClick={() => changeStatus(product)}>{product.active ? 'Ngừng' : 'Mở lại'}</ActionButton></>}</div></td>
          </tr>{viewing?.id===product.id&&<tr className="product-detail-row"><td colSpan={11}><ProductDetails product={viewing} forecastAlert={forecastAlerts.items.find(item => item.productId === viewing.id)} loading={viewLoading} canManage={canManage} onEdit={()=>open('edit',viewing)} onClose={()=>setViewing(null)}/></td></tr>}</Fragment>;
        })}
      </tbody></table></div>
      <footer><span>Hiển thị <b>{result.items.length}</b> trên {result.pagination.total} sản phẩm</span><div className="suite-pagination"><button disabled={page <= 1} onClick={() => setPage(value => value - 1)}>‹ Trước</button><span>Trang {page}/{result.pagination.totalPages}</span><button disabled={page >= result.pagination.totalPages} onClick={() => setPage(value => value + 1)}>Sau ›</button></div></footer>
    </section>
    {modal && <div className="ui-modal" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null); }}><form className="ui-modal-card product-form" onSubmit={save} key={`${modal}-${selected?.id ?? 'new'}`}>
      <header><h2>{modal === 'create' ? 'Thêm sản phẩm' : 'Cập nhật sản phẩm'}</h2><button type="button" onClick={() => setModal(null)}>×</button></header>
      {error && <div className="ui-error" role="alert">{error}</div>}
      <div className="form-grid">
        <div className="product-auto-code"><span>Mã sản phẩm · tự tăng</span><strong aria-live="polite">{(selected?.code ?? nextCode) || 'Đang lấy mã...'}</strong></div>
        <label className="full">Tên sản phẩm<input name="name" required maxLength={150} defaultValue={selected?.name}/></label>
        <label>Barcode<input name="barcode" required pattern="[0-9]{8,14}" defaultValue={selected?.skus[0]?.barcode} onBlur={event => checkField('barcode', event.target.value)} aria-invalid={!!fieldErrors.barcode}/>{checkingFields.barcode && <small>Đang kiểm tra mã…</small>}{fieldErrors.barcode && <small className="field-error" role="alert">{fieldErrors.barcode}</small>}<small>Mã vạch để máy quét tìm nhanh sản phẩm tại POS.</small></label>
        <label>Danh mục<select name="categoryId" required defaultValue={selected?.categoryId ?? ''}><option value="" disabled>Chọn danh mục</option>{categories.filter(item => item.active).map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        <ProductUnitFields product={selected}/>
        <label>Giá vốn<CurrencyInput name="costPrice" min={0} required defaultValue={selected?.skus[0]?.costPrice}/></label>
        <label>Giá bán<CurrencyInput name="sellingPrice" min={0} required defaultValue={selected?.skus[0]?.sellingPrice}/></label>
        <div className="full"><ProductImagePicker currentUrl={selected?.imageUrl}/></div>
      </div>
      <footer><button type="button" className="outline-button" onClick={() => setModal(null)}>Đóng</button><button className="primary-button" disabled={saving}>{saving ? 'Đang tối ưu ảnh và lưu…' : 'Lưu sản phẩm'}</button></footer>
    </form></div>}
    {importOpen && (
      <div
        className="ui-modal"
        onMouseDown={event => {
          if (event.target === event.currentTarget && !importBusy) setImportOpen(false);
        }}
      >
        <section className="ui-modal-card product-import-modal" style={{ width: 'min(920px, calc(100vw - 32px))' }}>
          <header>
            <div>
              <h2>Tải sản phẩm lên bằng Excel (.xlsx)</h2>
              <p>Tải form Excel mẫu để điền nhanh danh sách hàng hóa, sau đó chọn file để nhập hàng loạt vào hệ thống.</p>
            </div>
            <button type="button" aria-label="Đóng" disabled={importBusy} onClick={() => setImportOpen(false)}>
              ×
            </button>
          </header>
          {importError && (
            <div className="ui-error" role="alert">
              {importError}
            </div>
          )}
          <div style={{ padding: '18px 24px', display: 'grid', gap: 16 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                padding: '14px 16px',
                borderRadius: 12,
                border: '1px solid #cce3de',
                background: '#f4fbf9',
              }}
            >
              <div style={{ display: 'grid', gap: 3 }}>
                <strong style={{ color: '#0f3936' }}>Bước 1: Tải file Excel mẫu · Bước 2: Chọn file tải lên</strong>
                <small style={{ color: '#475569' }}>
                  File mẫu đã điền sẵn danh mục hợp lệ của cửa hàng và 2 sản phẩm mẫu chuẩn định dạng.
                </small>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="outline-button"
                  disabled={importBusy}
                  onClick={() => void downloadImportTemplate()}
                >
                  ⬇ Tải form Excel mẫu (.xlsx)
                </button>
                <label
                  className="primary-button"
                  style={{ cursor: importBusy ? 'not-allowed' : 'pointer', margin: 0 }}
                >
                  {importBusy ? 'Đang xử lý…' : '📂 Chọn file Excel tải lên'}
                  <input
                    type="file"
                    accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    disabled={importBusy}
                    style={{ display: 'none' }}
                    onChange={event => {
                      const file = event.target.files?.[0];
                      if (file) void parseImportExcel(file);
                      event.currentTarget.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            {importRows.length > 0 && (
              <div className="table-scroll" style={{ maxHeight: 340, border: '1px solid #e2ece9', borderRadius: 10 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Dòng</th>
                      <th>Tên sản phẩm</th>
                      <th>Barcode</th>
                      <th>Danh mục</th>
                      <th>ĐVT</th>
                      <th className="numeric">Giá vốn</th>
                      <th className="numeric">Giá bán</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importRows.map(row => (
                      <tr key={`${row.rowNumber}-${row.barcode}`}>
                        <td>#{row.rowNumber}</td>
                        <td><strong>{row.name || '—'}</strong></td>
                        <td><code>{row.barcode || '—'}</code></td>
                        <td>{row.categoryName || '—'}</td>
                        <td>{row.unit}</td>
                        <td className="numeric">{money(row.costPrice)}</td>
                        <td className="numeric"><strong>{money(row.sellingPrice)}</strong></td>
                        <td>
                          <StatusBadge
                            tone={row.status === 'IMPORTED' ? 'green' : row.status === 'READY' ? 'cyan' : 'red'}
                          >
                            {row.message}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <footer>
            <button type="button" className="outline-button" disabled={importBusy} onClick={() => setImportOpen(false)}>
              Đóng
            </button>
            <button
              type="button"
              className="primary-button"
              disabled={importBusy || importRows.filter(r => r.status === 'READY').length === 0}
              onClick={() => void submitImportRows()}
            >
              {importBusy
                ? 'Đang tạo sản phẩm…'
                : `Nhập ${importRows.filter(r => r.status === 'READY').length} sản phẩm hợp lệ`}
            </button>
          </footer>
        </section>
      </div>
    )}
    {exportOpen && <div className="ui-modal" onMouseDown={event => { if (event.target === event.currentTarget) setExportOpen(false); }}><section className="ui-modal-card product-export-modal"><header><div><h2>Tùy chọn cột xuất Excel (.xlsx)</h2><p>Chọn các cột và hình ảnh cần nhúng trực tiếp vào bảng tính Excel.</p></div><button type="button" aria-label="Đóng" onClick={() => setExportOpen(false)}>×</button></header><div className="product-export-fields"><label><input type="checkbox" data-export-image defaultChecked/> <b>Ảnh sản phẩm (nhúng trực tiếp vào ô Excel)</b></label>{['Mã sản phẩm', 'Tên sản phẩm', 'Danh mục', 'Đơn vị', 'Tồn kho', 'Giá vốn', 'Giá bán', 'Barcode', 'Trạng thái'].map((label, index) => <label key={label}><input type="checkbox" data-export-field value={index} defaultChecked/> {label}</label>)}</div><footer><button className="outline-button" type="button" onClick={() => setExportOpen(false)}>Bỏ qua</button><button className="primary-button" type="button" onClick={exportProducts}>Xuất Excel kèm ảnh</button></footer></section></div>}
    {categoryModal && <div className="ui-modal" onMouseDown={event => { if (event.target === event.currentTarget) setCategoryModal(false); }}><div className="ui-modal-card category-manager-modal">
      <header><div><h2>Quản lý danh mục sản phẩm</h2><p>Tạo, cập nhật và ngừng danh mục không còn sử dụng.</p></div><button type="button" onClick={() => setCategoryModal(false)}>×</button></header>
      {error && <div className="ui-error" role="alert">{error}</div>}
      <div className="category-manager-grid">
        <form onSubmit={saveCategory} key={editingCategory?.id ?? 'new'}>
          <h3>{editingCategory ? 'Cập nhật danh mục' : 'Thêm danh mục'}</h3>
          <label>Tên danh mục<input name="name" required maxLength={100} defaultValue={editingCategory?.name} placeholder="Đồ uống" /></label>
          <label>Mô tả<textarea name="description" maxLength={500} rows={4} defaultValue={editingCategory?.description ?? ''} placeholder="Mô tả ngắn về nhóm sản phẩm" /></label>
          <div className="category-form-actions">{editingCategory && <button type="button" className="outline-button" onClick={() => setEditingCategory(null)}>Tạo mới</button>}<button className="primary-button" disabled={saving}>{saving ? 'Đang lưu…' : editingCategory ? 'Lưu thay đổi' : 'Thêm danh mục'}</button></div>
        </form>
         <div className="category-manager-list"><table><thead><tr><th>Danh mục</th><th className="numeric">Sản phẩm</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>{categories.length ? categories.map(category => <tr key={category.id}><td><strong>{category.name}</strong><small>{category.code}{category.description ? ` · ${category.description}` : ''}</small></td><td className="numeric">{category._count.products}</td><td><StatusBadge tone={category.active ? 'green' : 'red'}>{category.active ? 'Hoạt động' : 'Đã ngừng'}</StatusBadge></td><td><div className="row-actions"><ActionButton tone="edit" onClick={() => { setError(''); setEditingCategory(category); }}>Sửa</ActionButton><ActionButton tone={category.active ? 'danger' : 'approve'} onClick={() => changeCategoryStatus(category)}>{category.active ? 'Ngừng' : 'Mở lại'}</ActionButton></div></td></tr>) : <tr><td colSpan={4}><TableState message="Chưa có danh mục."/></td></tr>}</tbody></table></div>
      </div>
      <footer><button className="outline-button" type="button" onClick={() => setCategoryModal(false)}>Đóng</button></footer>
    </div></div>}
  </div>;
}
