import { useState, type CSSProperties } from 'react';
import { BriefcaseBusiness, ChartNoAxesCombined, ExternalLink, FileText, LayoutDashboard, PiggyBank, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type RowType = 'income' | 'contribution' | 'expense' | 'saving' | 'income-total' | 'expense-total' | 'other';
type SheetRow = { label: string; rowNumber: number; type: RowType; values: number[] };
type View = 'resumen' | 'anual' | 'categorias' | 'ahorros' | 'autonomos';
type AppsScriptPayload = { values?: (string | number | boolean)[][]; years?: number[]; sheetName?: string; sheets?: Record<string, (string | number | boolean)[][]>; error?: string };
type Invoice = { client: string; number: string; clientId: string; issueDate: string; collectionDate: string; billed: number; irpf: number; iva: number; paid: number; invoiceStatus: string; ivaStatus: string; ivaDueDate: string };
type ExpenseRow = { label: string; monthly: number[]; total: number };
type SavingsPosition = { name: string; amount: number };
type SavingsGroup = { name: string; total: number; positions: SavingsPosition[] };

declare global {
  interface ImportMeta { readonly env: { readonly VITE_GOOGLE_APPS_SCRIPT_URL?: string } }
}

const months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const statementRows = { jointContribution: 2, franContribution: 7, elenaContribution: 8, elenaInvestment: 9, elenaSavings: 10, jointSavings: 11, expenseTotal: 13, incomeTotal: 46 };
const sheetUrl = 'https://docs.google.com/spreadsheets/d/1guiYQ_gslGv325ttmCwve0y-G-h0tXssC-CHdVb-WuA/edit';
const appsScriptUrl = import.meta.env.VITE_GOOGLE_APPS_SCRIPT_URL?.trim() ?? '';
const colors = ['#187c68', '#e49b38', '#4f83c2', '#b86855', '#8b78ad', '#6d9f86', '#d2769a', '#87949b', '#c2a64d', '#5eaaa6', '#9a6d54', '#7391b6'];
const money = (value: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(value);
const isMobileBrowser = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (window.innerWidth <= 700 && 'ontouchstart' in window);

function parseAmount(value: string | number | boolean | undefined): number {
  if (!value) return 0;
  const cleaned = String(value).replace(/[€\s]/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeCell(value: string | number | boolean | undefined): string {
  return String(value ?? '').replace(/^\uFEFF/, '').trim().toLocaleLowerCase('es');
}

const normalizeHeader = (value: string | number | boolean | undefined) => normalizeCell(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const normalizeLabel = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es').trim();
const isInvestmentLabel = (value: string) => /invers|invertid/.test(normalizeLabel(value));
const isContributionLabel = (value: string) => /cuenta\s+conjunta|aportaci[oó]n\s+(conjunta|fran|elena)|^(fran|elena)$/.test(normalizeLabel(value));
const spanishMonths: Record<string, string> = { ene: '01', enero: '01', feb: '02', febrero: '02', mar: '03', marzo: '03', abr: '04', abril: '04', may: '05', mayo: '05', jun: '06', junio: '06', jul: '07', julio: '07', ago: '08', agosto: '08', sep: '09', sept: '09', septiembre: '09', oct: '10', octubre: '10', nov: '11', noviembre: '11', dic: '12', diciembre: '12' };
function parseSpanishDate(value: string | number | boolean | undefined): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const numeric = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
  if (numeric) return `${numeric[3]}-${numeric[2].padStart(2, '0')}-${numeric[1].padStart(2, '0')}`;
  const match = raw.toLocaleLowerCase('es').match(/(\d{1,2})\s+([a-záéíóú]+)\s+(\d{4})/);
  if (!match) return '';
  const month = spanishMonths[normalizeHeader(match[2])];
  return month ? `${match[3]}-${month}-${match[1].padStart(2, '0')}` : '';
}

function parseExpenseSheet(table: (string | number | boolean)[][]): { year: number; rows: ExpenseRow[] } {
  const isMonthHeader = (value: string, month: string) => new RegExp(`^${month}(?:\\s+\\d{4})?$`, 'i').test(value);
  const headerIndex = table.findIndex(row => row.filter(cell => months.some(month => isMonthHeader(normalizeHeader(cell), month))).length >= 2 || row.some(cell => /^total\s+\d{4}$/i.test(normalizeHeader(cell))));
  if (headerIndex < 0) throw new Error('No encuentro la fila de meses en GASTOS DE.');
  const header = table[headerIndex].map(normalizeHeader);
  const monthColumns = months.map(name => header.findIndex(value => isMonthHeader(value, name)));
  const detectedTotalColumn = header.findIndex(value => /^total(?:\s+\d{4})?$/.test(value));
  const totalColumn = detectedTotalColumn >= 0 ? detectedTotalColumn : header.length - 1;
  const totalHeader = totalColumn >= 0 ? header[totalColumn].match(/(\d{4})/) : null;
  const year = totalHeader ? Number(totalHeader[1]) : new Date().getFullYear();
  const rows = table.slice(headerIndex + 1).map(record => {
    const firstMonthColumn = monthColumns.find(index => index >= 0) ?? record.length;
    const label = String(record.find((cell, index) => index < firstMonthColumn && String(cell ?? '').trim()) ?? '').trim();
    const monthly = monthColumns.map(index => index >= 0 ? parseAmount(record[index]) : 0);
    const total = totalColumn >= 0 ? parseAmount(record[totalColumn]) : monthly.reduce((sum, value) => sum + value, 0);
    return { label, monthly, total };
  }).filter(row => row.label && !/^total(?:\s+gastos?)?$/i.test(row.label) && row.total !== 0);
  if (!rows.length) throw new Error('La pestaña GASTOS DE no contiene gastos numéricos.');
  return { year, rows };
}
function parseInvoices(table: (string | number | boolean)[][]): Invoice[] {
  const headerIndex = table.findIndex(row => row.map(normalizeHeader).filter(value => value === 'nombre del cliente' || value === 'total facturado' || value === 'factura num.').length >= 3);
  if (headerIndex < 0) throw new Error('No encuentro la tabla de facturas. Revisa que incluya Nombre del cliente, Fecha de emisión y Total facturado.');
  const header = table[headerIndex].map(normalizeHeader);
  const find = (...names: string[]) => header.findIndex(value => names.includes(value));
  const columns = { client: find('nombre del cliente'), number: find('factura num.', 'factura num', 'numero de factura'), clientId: find('id del cliente'), issueDate: find('fecha de emision'), collectionDate: find('fecha de cobro'), billed: find('total facturado'), irpf: find('impuesto (15%)', 'impuesto'), iva: find('iva'), paid: find('monto total pagado', 'total pagado'), invoiceStatus: find('estado de la factura'), ivaStatus: find('estado iva'), ivaDueDate: find('fecha pago iva') };
  return table.slice(headerIndex + 1).map(row => ({
    client: String(row[columns.client] ?? '').trim(), number: String(row[columns.number] ?? '').trim(), clientId: String(row[columns.clientId] ?? '').trim(), issueDate: parseSpanishDate(row[columns.issueDate]), collectionDate: parseSpanishDate(row[columns.collectionDate]), billed: parseAmount(row[columns.billed]), irpf: parseAmount(row[columns.irpf]), iva: parseAmount(row[columns.iva]), paid: parseAmount(row[columns.paid]), invoiceStatus: String(row[columns.invoiceStatus] ?? '').trim(), ivaStatus: String(row[columns.ivaStatus] ?? '').trim(), ivaDueDate: parseSpanishDate(row[columns.ivaDueDate]),
  })).filter(invoice => invoice.client && invoice.issueDate);
}

function parseSheet(table: (string | number | boolean)[][]): SheetRow[] {
  const headerIndex = table.findIndex(record => record.filter(cell => months.includes(normalizeCell(cell))).length >= 6);
  if (headerIndex < 0) {
    const sample = table.slice(0, 4).map(record => record.map(normalizeCell).filter(Boolean).join(' | ')).filter(Boolean).join(' / ');
    throw new Error(`No encuentro la fila de meses en la pestaña. Primeras filas: ${sample || 'vacías'}. Comprueba que la hoja se llama GASTOS <año> y contiene enero-diciembre.`);
  }
  const header = table[headerIndex].map(normalizeCell);
  const monthColumns = months.map(name => header.indexOf(name));
  if (monthColumns.every(index => index < 0)) throw new Error('La hoja debe incluir al menos una columna mensual reconocible.');
  let section: 'income' | 'expense' | 'other' = 'income';
  const rows: SheetRow[] = [];
  for (let rowIndex = headerIndex + 1; rowIndex < table.length; rowIndex++) {
    const record = table[rowIndex];
    const sheetRowNumber = rowIndex + 1;
    const label = String(record[0] ?? '').trim();
    const normalized = normalizeLabel(label);
    if (!label) continue;
    // Las filas de GASTOS 2027 no tienen por qué conservar la posición de las
    // hojas anteriores. La etiqueta es la fuente de verdad; los números solo
    // se mantienen como compatibilidad con el formato antiguo.
    if (/^gastos?(?:\s+totales?)?$/.test(normalized)) {
      section = 'expense';
      rows.push({ label, rowNumber: sheetRowNumber, type: 'expense-total', values: monthColumns.map(index => parseAmount(record[index])) });
      continue;
    }
    if (normalized === 'sobra') { section = 'other'; continue; }
    // No uses una posición fija para los ingresos: si se inserta una fila en la
    // hoja, esa posición puede apuntar a otro concepto y mostrar un importe
    // ajeno (por ejemplo, un valor fijo de 100 €). La etiqueta es la fuente de
    // verdad; getValue() ya tiene un cálculo alternativo si no hay total.
    if (/^(ingresos?|total\s+de\s+ingresos|ingresos?\s+totales?)$/.test(normalized)) {
      rows.push({ label, rowNumber: sheetRowNumber, type: 'income-total', values: monthColumns.map(index => parseAmount(record[index])) });
      continue;
    }
    if (isContributionLabel(label) || [statementRows.jointContribution, statementRows.franContribution, statementRows.elenaContribution].includes(sheetRowNumber)) {
      rows.push({ label, rowNumber: sheetRowNumber, type: 'contribution', values: monthColumns.map(index => parseAmount(record[index])) });
      continue;
    }
    const isSavingsRow = normalized.startsWith('ahorro') || isInvestmentLabel(label);
    const type: RowType = isSavingsRow ? 'saving' : section === 'expense' ? 'expense' : section === 'income' ? 'income' : 'other';
    if (type !== 'other') rows.push({ label, rowNumber: sheetRowNumber, type, values: monthColumns.map(index => parseAmount(record[index])) });
  }
  if (!rows.some(item => item.type === 'income-total' || item.type === 'income') || !rows.some(item => item.type === 'expense-total' || item.type === 'expense')) {
    throw new Error('No encuentro filas de ingresos y gastos en la hoja.');
  }
  return rows;
}

function parseSavingsSheet(table: (string | number | boolean)[][]): SavingsGroup[] {
  const groups: SavingsGroup[] = [];
  let current: SavingsGroup | undefined;
  const ownerPattern = /^(ahorro\s+(elena|fran)|conjunto)$/;
  const isAmountCell = (value: string | number | boolean | undefined) => {
    if (typeof value === 'number') return Number.isFinite(value);
    if (typeof value !== 'string') return false;
    return /^-?\s*\d[\d.\s]*(?:,\d+)?\s*€?$/.test(value.trim());
  };

  for (const record of table) {
    const ownerColumn = record.findIndex(value => ownerPattern.test(normalizeCell(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')));
    let scanFrom = 0;
    if (ownerColumn >= 0) {
      const name = String(record[ownerColumn] ?? '').trim();
      const totalColumn = record.findIndex((value, column) => column > ownerColumn && isAmountCell(value));
      const totalCell = totalColumn >= 0 ? record[totalColumn] : undefined;
      current = { name, total: parseAmount(totalCell), positions: [] };
      groups.push(current);
      scanFrom = totalColumn >= 0 ? totalColumn + 1 : ownerColumn + 1;
    }
    if (!current) continue;
    for (let column = scanFrom; column < record.length; column++) {
      const positionName = String(record[column] ?? '').trim();
      if (!positionName || ownerPattern.test(normalizeCell(positionName))) continue;
      const amountColumn = record.findIndex((value, nextColumn) => nextColumn > column && isAmountCell(value));
      if (amountColumn < 0) continue;
      current.positions.push({ name: positionName, amount: parseAmount(record[amountColumn]) });
      column = amountColumn;
    }
  }
  if (groups.length === 0) {
    throw new Error('La pestaña se encontró, pero no detecté las etiquetas AHORRO ELENA, AHORRO FRAN o CONJUNTO. Revisa la versión de Code.gs desplegada y que los nombres estén en celdas individuales.');
  }
  return groups;
}

function getValue(rows: SheetRow[], type: RowType, monthIndex: number): number {
  const summary = rows.find(item => item.type === type);
  if (summary) return summary.values[monthIndex] ?? 0;
  const fallbackType = type === 'income-total' ? 'income' : 'expense';
  return rows.filter(item => item.type === fallbackType).reduce((total, item) => total + (item.values[monthIndex] ?? 0), 0);
}

function fetchAppsScriptSheet(endpoint: string, year: number): Promise<AppsScriptPayload> {
  if (isMobileBrowser()) {
    return fetchAppsScriptThroughBridge(endpoint, { year: String(year) });
  }
  return new Promise((resolve, reject) => {
    const callbackName = `__franelaSheet_${crypto.randomUUID().replace(/-/g, '_')}`;
    const script = document.createElement('script');
    const callbacks = window as unknown as Record<string, (payload: AppsScriptPayload) => void>;
    const finish = (error?: Error, data?: AppsScriptPayload) => {
      window.clearTimeout(timeout);
      delete callbacks[callbackName];
      script.remove();
      if (error) { reject(error); return; }
      if (!data) { reject(new Error('Apps Script devolvió una respuesta vacía.')); return; }
      resolve(data);
    };
    const timeout = window.setTimeout(() => finish(new Error('Apps Script no devolvió una respuesta. Autoriza primero la Web App en una pestaña normal y verifica que su URL /exec sea la misma que usa el dashboard.')), 30000);
    callbacks[callbackName] = data => finish(undefined, data);
    script.onerror = () => finish(new Error('Google no pudo cargar la respuesta. Publica la versión actual de Code.gs en la Web App, comprueba que la URL termina en /exec y que el dominio de este dashboard está en ALLOWED_APP_ORIGINS.'));
    script.async = true;
    const url = new URL(endpoint);
    url.searchParams.set('mode', 'data');
    url.searchParams.set('parentOrigin', window.location.origin);
    url.searchParams.set('year', String(year));
    url.searchParams.set('callback', callbackName);
    url.searchParams.set('_', String(Date.now()));
    script.src = url.toString();
    document.head.appendChild(script);
  });
}

function fetchAppsScriptThroughBridge(endpoint: string, params: Record<string, string>): Promise<AppsScriptPayload> {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint);
    url.searchParams.set('mode', 'bridge');
    url.searchParams.set('parentOrigin', window.location.origin);
    Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
    const bridgeWindow = window.open(url.toString(), '_blank');
    if (!bridgeWindow) {
      reject(new Error('El navegador bloqueó la ventana de Google. Permite ventanas emergentes y vuelve a intentarlo.'));
      return;
    }
    const onMessage = (event: MessageEvent<{ source?: string; payload?: AppsScriptPayload }>) => {
      if (event.source !== bridgeWindow || event.data?.source !== 'franela-finanzas' || !event.data.payload) return;
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timeout);
      bridgeWindow.close();
      resolve(event.data.payload);
    };
    const timeout = window.setTimeout(() => {
      window.removeEventListener('message', onMessage);
      bridgeWindow.close();
      reject(new Error('Google no respondió. Vuelve a autorizar Apps Script y permite ventanas emergentes en el navegador móvil.'));
    }, 30000);
    window.addEventListener('message', onMessage);
  });
}

function fetchAppsScriptSavings(endpoint: string): Promise<AppsScriptPayload> {
  if (isMobileBrowser()) {
    return fetchAppsScriptThroughBridge(endpoint, { sheet: 'savings' });
  }
  return new Promise((resolve, reject) => {
    const callbackName = `__franelaSheet_${crypto.randomUUID().replace(/-/g, '_')}`;
    const script = document.createElement('script');
    const callbacks = window as unknown as Record<string, (payload: AppsScriptPayload) => void>;
    const finish = (error?: Error, data?: AppsScriptPayload) => {
      window.clearTimeout(timeout);
      delete callbacks[callbackName];
      script.remove();
      if (error) { reject(error); return; }
      if (!data) { reject(new Error('Apps Script devolvió una respuesta vacía.')); return; }
      resolve(data);
    };
    const timeout = window.setTimeout(() => finish(new Error('Apps Script no respondió al leer AHORROS.')), 30000);
    callbacks[callbackName] = data => finish(undefined, data);
    script.onerror = () => finish(new Error('Google no pudo cargar la hoja AHORROS.'));
    script.async = true;
    const url = new URL(endpoint);
    url.searchParams.set('mode', 'data');
    url.searchParams.set('sheet', 'savings');
    url.searchParams.set('parentOrigin', window.location.origin);
    url.searchParams.set('callback', callbackName);
    url.searchParams.set('_', String(Date.now()));
    script.src = url.toString();
    document.head.appendChild(script);
  });
}

function fetchAppsScriptAutonomos(endpoint: string): Promise<AppsScriptPayload> {
  if (isMobileBrowser()) return fetchAppsScriptThroughBridge(endpoint, { sheet: 'autonomos' });
  return new Promise((resolve, reject) => {
    const callbackName = `__franelaSheet_${crypto.randomUUID().replace(/-/g, '_')}`;
    const script = document.createElement('script');
    const callbacks = window as unknown as Record<string, (payload: AppsScriptPayload) => void>;
    const finish = (error?: Error, data?: AppsScriptPayload) => { window.clearTimeout(timeout); delete callbacks[callbackName]; script.remove(); if (error) reject(error); else if (!data) reject(new Error('Apps Script devolvió una respuesta vacía.')); else resolve(data); };
    const timeout = window.setTimeout(() => finish(new Error('Apps Script no respondió al leer AUTÓNOMOS.')), 30000);
    callbacks[callbackName] = data => finish(undefined, data);
    script.onerror = () => finish(new Error('Google no pudo cargar AUTÓNOMOS. Publica la versión actual de Code.gs en la Web App.'));
    script.async = true;
    const url = new URL(endpoint);
    url.searchParams.set('mode', 'data'); url.searchParams.set('sheet', 'autonomos'); url.searchParams.set('parentOrigin', window.location.origin); url.searchParams.set('callback', callbackName); url.searchParams.set('_', String(Date.now()));
    script.src = url.toString(); document.head.appendChild(script);
  });
}

export default function FinancialDashboard() {
  const [rows, setRows] = useState<SheetRow[]>([]);
  const [savingsGroups, setSavingsGroups] = useState<SavingsGroup[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [autonomosExpenses, setAutonomosExpenses] = useState<ExpenseRow[]>([]);
  const [autonomosExpenseYear, setAutonomosExpenseYear] = useState(new Date().getFullYear());
  const [autonomosLoaded, setAutonomosLoaded] = useState(false);
  const [year, setYear] = useState(new Date().getFullYear());
  const [selectedYears, setSelectedYears] = useState<number[]>([new Date().getFullYear()]);
  const [rowsByYear, setRowsByYear] = useState<Record<number, SheetRow[]>>({});
  const [availableYears, setAvailableYears] = useState<number[]>([]);
  const [view, setView] = useState<View>('resumen');
  const [monthIndex, setMonthIndex] = useState(9);
  const [autonomosYear, setAutonomosYear] = useState(new Date().getFullYear());
  const [autonomosMonth, setAutonomosMonth] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);

  const expenseRows = rows.filter(item => item.type === 'expense');
  const savingRows = rows.filter(item => item.type === 'saving');
  const investmentRows = savingRows.filter(item => isInvestmentLabel(item.label));
  const savingsOnlyRows = savingRows.filter(item => !isInvestmentLabel(item.label));
  const expenseTotal = rows.find(item => item.type === 'expense-total');
  const monthlyRowsValue = (selectedRows: SheetRow[], selectedMonth: number) => selectedRows.reduce((total, row) => total + (row.values[selectedMonth] ?? 0), 0);
  const monthlyExpenseValue = (selectedMonth: number) => expenseTotal?.values[selectedMonth] ?? monthlyRowsValue(expenseRows, selectedMonth);
  const monthlyBreakdown = (selectedRows: SheetRow[]) => selectedRows
    .map(row => ({ label: row.label, amount: row.values[monthIndex] ?? 0 }));
  const income = getValue(rows, 'income-total', monthIndex);
  const expenses = monthlyExpenseValue(monthIndex);
  const savings = monthlyRowsValue(savingsOnlyRows, monthIndex);
  const investment = monthlyRowsValue(investmentRows, monthIndex);
  const monthlyExpenseBreakdown = monthlyBreakdown(expenseRows);
  const monthlySavingsBreakdown = monthlyBreakdown(savingsOnlyRows);
  const monthlyInvestmentBreakdown = monthlyBreakdown(investmentRows);
  const monthlyPercent = (value: number, total: number) => total ? value / total * 100 : 0;
  const contributionValue = (person: 'conjunta' | 'fran' | 'elena', fallbackRowNumber: number) => {
    const match = rows.find(row => row.type === 'contribution' && normalizeLabel(row.label).includes(person));
    return match?.values[monthIndex] ?? rows.find(row => row.rowNumber === fallbackRowNumber)?.values[monthIndex] ?? 0;
  };
  const incomeContributions = [
    { label: 'Cuenta conjunta', rowNumber: statementRows.jointContribution, person: 'conjunta' as const },
    { label: 'Fran', rowNumber: statementRows.franContribution, person: 'fran' as const },
    { label: 'Elena', rowNumber: statementRows.elenaContribution, person: 'elena' as const },
  ].map(item => ({ ...item, amount: contributionValue(item.person, item.rowNumber) }));
  const annualIncome = months.reduce((total, _, index) => total + getValue(rows, 'income-total', index), 0);
  const annualRowValue = (rowNumber: number) => rows.find(item => item.rowNumber === rowNumber)?.values.reduce((sum, value) => sum + value, 0) ?? 0;
  const annualInvestmentBreakdown = investmentRows.map(row => ({ label: row.label, amount: annualRowValue(row.rowNumber) }));
  const annualSavingsBreakdown = savingsOnlyRows.map(row => ({ label: row.label, amount: annualRowValue(row.rowNumber) }));
  const annualExpenseBreakdown = expenseRows.map(row => ({ label: row.label, amount: annualRowValue(row.rowNumber) }));
  const annualExpenses = expenseTotal
    ? expenseTotal.values.reduce((total, value) => total + value, 0)
    : annualExpenseBreakdown.reduce((total, item) => total + item.amount, 0);
  const annualInvestment = annualInvestmentBreakdown.reduce((total, item) => total + item.amount, 0);
  const annualSavings = annualSavingsBreakdown.reduce((total, item) => total + item.amount, 0);
  const annualPercent = (value: number) => annualIncome ? value / annualIncome * 100 : 0;
  const investmentPercent = (value: number) => annualInvestment ? value / annualInvestment * 100 : 0;
  const savingsPercent = (value: number) => annualSavings ? value / annualSavings * 100 : 0;
  const expensePercent = (value: number) => annualExpenses ? value / annualExpenses * 100 : 0;
  const monthlyChart = months.map((name, index) => ({
    name: name.slice(0, 3),
    ingresos: getValue(rows, 'income-total', index),
    gastos: monthlyExpenseValue(index),
    ahorro: monthlyRowsValue(savingsOnlyRows, index),
    inversion: monthlyRowsValue(investmentRows, index),
  }));
  const yearlyChart = months.map((name, index) => ({
    name: name.slice(0, 3),
    ingresos: getValue(rows, 'income-total', index),
    gastos: monthlyExpenseValue(index),
    ahorro: monthlyRowsValue(savingsOnlyRows, index),
    inversion: monthlyRowsValue(investmentRows, index),
  }));
  const annualSpending = rows.filter(item => item.type === 'expense')
    .map((item, index) => ({ name: item.label, value: item.values.reduce((sum, amount) => sum + amount, 0), fill: colors[index % colors.length] }))
    .filter(item => item.value > 0)
    .sort((a, b) => b.value - a.value);
  const spending = rows.filter(item => item.type === 'expense' && (item.values[monthIndex] ?? 0) !== 0)
    .map((item, index) => ({ name: item.label, value: item.values[monthIndex], fill: colors[index % colors.length] }))
    .sort((a, b) => b.value - a.value);
  const pageTitle = view === 'resumen' ? 'Resumen mensual' : view === 'anual' ? 'Resumen anual' : view === 'ahorros' ? 'Ahorros' : view === 'autonomos' ? 'Autónomos' : 'Categorías';
  const totalSavings = savingsGroups.reduce((total, group) => total + group.total, 0);

  const autonomosYears = Array.from(new Set(invoices.map(invoice => Number(invoice.issueDate.slice(0, 4))))).sort((a, b) => b - a);
  const autonomosFiltered = invoices.filter(invoice => Number(invoice.issueDate.slice(0, 4)) === autonomosYear && (autonomosMonth === 'all' || invoice.issueDate.slice(5, 7) === autonomosMonth));
  const autonomosTotals = autonomosFiltered.reduce((total, invoice) => ({
    billed: total.billed + invoice.billed,
    paid: total.paid + (/pagad/i.test(invoice.invoiceStatus) ? invoice.billed : 0),
    irpf: total.irpf + invoice.irpf,
    iva: total.iva + invoice.iva,
    ivaPaid: total.ivaPaid + (/pagad/i.test(invoice.ivaStatus) ? invoice.iva : 0),
    ivaPending: total.ivaPending + (/pagad/i.test(invoice.ivaStatus) ? 0 : invoice.iva),
  }), { billed: 0, paid: 0, irpf: 0, iva: 0, ivaPaid: 0, ivaPending: 0 });
  const expenseMonthIndex = autonomosMonth === 'all' ? -1 : Number(autonomosMonth) - 1;
  const totalSpent = autonomosExpenseYear === autonomosYear
    ? autonomosExpenses.reduce((sum, expense) => sum + (expenseMonthIndex < 0 ? expense.total : expense.monthly[expenseMonthIndex] ?? 0), 0)
    : 0;
  const irpfTaxableBase = Math.max(0, autonomosTotals.billed - totalSpent);
  const irpfPending = irpfTaxableBase * 0.209;
  const totalTaxes = autonomosTotals.irpf + irpfPending;
  const ebitdaBilled = autonomosTotals.billed - totalSpent - totalTaxes;

  const categoryNames = Array.from(new Set(Object.values(rowsByYear).flatMap(yearRows => yearRows.filter(item => item.type === 'expense').map(item => item.label))));
  const activeCategory = categoryNames.includes(selectedCategory) ? selectedCategory : categoryNames[0] ?? '';
  const selectedYearRows = selectedYears.map(selectedYear => ({ year: selectedYear, rows: rowsByYear[selectedYear] })).filter((entry): entry is { year: number; rows: SheetRow[] } => Boolean(entry.rows));
  const categoryTotals = categoryNames.map((label, index) => ({
    label,
    color: colors[index % colors.length],
    byYear: selectedYearRows.map(entry => ({
      year: entry.year,
      amount: entry.rows.find(item => item.type === 'expense' && item.label === label)?.values.reduce((sum, value) => sum + value, 0) ?? 0,
    })),
  })).map(item => ({ ...item, total: item.byYear.reduce((sum, entry) => sum + entry.amount, 0) })).map(item => ({ ...item, monthlyAverage: item.total / Math.max(1, selectedYearRows.length * 12) })).sort((a, b) => b.total - a.total);
  const totalCategoryExpenses = categoryTotals.reduce((sum, item) => sum + item.total, 0);
  const categoryLineData = months.map((_, month) => {
    const point: Record<string, string | number> = { month: months[month].slice(0, 3) };
    selectedYearRows.forEach(entry => {
      point[String(entry.year)] = entry.rows.find(item => item.type === 'expense' && item.label === activeCategory)?.values[month] ?? 0;
    });
    return point;
  });

  async function loadYearData(requestedYear: number) {
    const payload = await fetchAppsScriptSheet(appsScriptUrl, requestedYear);
    if (payload.error) {
      // Aunque el año solicitado falle (por ejemplo, al entrar por primera
      // vez en 2026 cuando ya se ha creado GASTOS 2027), Apps Script devuelve
      // la lista de hojas disponibles. La conservamos para poder seleccionar
      // el año correcto desde la pantalla de acceso.
      if (payload.years?.length) setAvailableYears(payload.years);
      throw new Error(payload.error);
    }
    const expectedSheet = `GASTOS ${requestedYear}`;
    if (payload.sheetName?.trim().toLocaleLowerCase('es') !== expectedSheet.toLocaleLowerCase('es')) {
      throw new Error(`La Web App no confirma la pestaña ${expectedSheet}; actualiza Code.gs y despliega una nueva versión.`);
    }
    if (!payload.values?.length) throw new Error(`La pestaña ${expectedSheet} no devolvió datos.`);
    return { parsed: parseSheet(payload.values), payload };
  }

  async function syncSheet(requestedYear = year) {
    if (!appsScriptUrl) return;
    setYear(requestedYear); setLoading(true); setStatus('');
    let householdMessage = '';
    let autonomosMessage = '';
    try {
      const { parsed, payload } = await loadYearData(requestedYear);
      setAvailableYears(payload.years ?? []);
      setRows(parsed);
      setRowsByYear(previous => ({ ...previous, [requestedYear]: parsed }));
      setSelectedYears(previous => previous.includes(requestedYear) ? previous : [...previous, requestedYear]);
      householdMessage = `Gastos: ${payload.sheetName} · ${parsed.length} filas`;
    } catch (error) {
      householdMessage = `Gastos no cargados: ${error instanceof Error ? error.message : 'no se pudo conectar con Google Sheets.'}`;
      setRows([]);
    }
    try {
      const payload = await fetchAppsScriptAutonomos(appsScriptUrl);
      if (payload.error) throw new Error(payload.error);
      const tables = Object.entries(payload.sheets ?? {});
      const invoiceSheet = tables.find(([name, values]) => /factur|invoice/i.test(name) || values.some(row => row.map(normalizeHeader).includes('nombre del cliente')));
      if (!invoiceSheet) throw new Error('No encuentro la pestaña FACTURAS en la spreadsheet de autónomos.');
      const parsed = parseInvoices(invoiceSheet[1]);
      setInvoices(parsed);
      setAutonomosLoaded(true);
      const expenseSheet = tables.find(([name, values]) => normalizeHeader(name) === 'gastos de' || values.some(row => row.some(cell => /cuota\s+autonomos|licencia\s+canva/i.test(normalizeHeader(cell)))));
      if (expenseSheet) {
        const expenses = parseExpenseSheet(expenseSheet[1]);
        setAutonomosExpenses(expenses.rows);
        setAutonomosExpenseYear(expenses.year);
        const expenseTotal = expenses.rows.reduce((sum, expense) => sum + expense.total, 0);
        autonomosMessage = `Facturas: ${invoiceSheet[0]} · ${parsed.length} registros · Gastos: ${expenseSheet[0]} · ${money(expenseTotal)}`;
      } else {
        setAutonomosExpenses([]);
        autonomosMessage = `Facturas: ${invoiceSheet[0]} · ${parsed.length} registros · No encuentro GASTOS DE`;
      }
    } catch (error) {
      setInvoices([]);
      setAutonomosLoaded(false);
      autonomosMessage = `Facturas no cargadas: ${error instanceof Error ? error.message : 'no se pudo conectar con la spreadsheet.'}`;
    }
    setStatus(`${householdMessage} · ${autonomosMessage}`);
    setLoading(false);
  }

  async function syncSavings() {
    if (!appsScriptUrl) return;
    setLoading(true); setStatus('');
    try {
      const payload = await fetchAppsScriptSavings(appsScriptUrl);
      if (payload.error) {
        if (/año solicitado no es válido/i.test(payload.error)) throw new Error('La URL /exec apunta a una versión antigua de Apps Script que aún no reconoce la hoja AHORROS. Actualiza Code.gs y despliega una nueva versión.');
        throw new Error(payload.error);
      }
      if (payload.sheetName?.trim().toLocaleLowerCase('es') !== 'ahorros') throw new Error('La Web App no confirma la pestaña AHORROS. Actualiza Code.gs y despliega una nueva versión.');
      const groups = parseSavingsSheet(payload.values ?? []);
      setSavingsGroups(groups);
      setStatus(`Actualizado desde ${payload.sheetName}.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'No se pudo leer AHORROS.');
      setSavingsGroups([]);
    } finally { setLoading(false); }
  }

  async function syncAutonomos() {
    if (!appsScriptUrl) return;
    setLoading(true); setStatus('');
    try {
      const payload = await fetchAppsScriptAutonomos(appsScriptUrl);
      if (payload.error) throw new Error(payload.error);
      const tables = Object.entries(payload.sheets ?? {});
      const invoiceSheet = tables.find(([name, values]) => /factur|invoice/i.test(name) || values.some(row => row.map(normalizeHeader).includes('nombre del cliente')));
      if (!invoiceSheet) throw new Error('No encuentro la pestaña con la tabla de facturas en la spreadsheet de autónomos.');
      const parsed = parseInvoices(invoiceSheet[1]);
      setInvoices(parsed); setAutonomosLoaded(true);
      const expenseSheet = tables.find(([name, values]) => normalizeHeader(name) === 'gastos de' || values.some(row => row.some(cell => /cuota\s+autonomos|licencia\s+canva/i.test(normalizeHeader(cell)))));
      if (expenseSheet) {
        const expenses = parseExpenseSheet(expenseSheet[1]);
        setAutonomosExpenses(expenses.rows);
        setAutonomosExpenseYear(expenses.year);
      } else {
        setAutonomosExpenses([]);
      }
      const firstYear = Number(parsed[0]?.issueDate.slice(0, 4));
      if (Number.isFinite(firstYear)) setAutonomosYear(firstYear);
      const expenseLabel = expenseSheet ? ` y ${expenseSheet[0]}` : '';
      setStatus(`Actualizado desde ${invoiceSheet[0]} · ${parsed.length} facturas leídas${expenseLabel}.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'No se pudo leer la hoja de autónomos.');
    } finally { setLoading(false); }
  }

  async function toggleYear(selectedYear: number) {
    if (selectedYears.includes(selectedYear)) {
      if (selectedYears.length > 1) setSelectedYears(previous => previous.filter(item => item !== selectedYear));
      return;
    }
    setSelectedYears(previous => [...previous, selectedYear].sort((a, b) => a - b));
    if (rowsByYear[selectedYear]) return;
    setLoading(true);
    try {
      const { parsed, payload } = await loadYearData(selectedYear);
      setRowsByYear(previous => ({ ...previous, [selectedYear]: parsed }));
      setAvailableYears(payload.years ?? availableYears);
      setStatus(`GASTOS ${selectedYear} cargado para comparar.`);
    } catch (error) {
      setSelectedYears(previous => previous.filter(item => item !== selectedYear));
      setStatus(error instanceof Error ? error.message : `No se pudo leer GASTOS ${selectedYear}.`);
    } finally { setLoading(false); }
  }

  function authorizeAppsScript() {
    if (!appsScriptUrl) return;
    const url = new URL(appsScriptUrl);
    url.searchParams.set('mode', 'authorize');
    url.searchParams.set('parentOrigin', window.location.origin);
    // Los navegadores móviles suelen bloquear o aislar window.open aunque
    // proceda de un clic. En la misma pestaña Google conserva mejor la sesión;
    // el usuario puede volver atrás después de conceder el acceso.
    if (isMobileBrowser()) {
      window.location.assign(url.toString());
      return;
    }
    const authWindow = window.open(url.toString(), '_blank');
    if (!authWindow) {
      setStatus('El navegador bloqueó la ventana de Google. Abriendo la autorización en esta pestaña…');
      window.location.assign(url.toString());
      return;
    }
    setStatus('Completa el inicio de sesión y acepta el acceso de Apps Script en la pestaña nueva. Después vuelve aquí y carga la hoja.');
  }

  if (rows.length === 0 && !autonomosLoaded) return <main className="google-gate">
    <section className="google-gate-panel">
      <a className="finance-brand gate-brand" href="#inicio"><span className="brand-symbol">f</span><span>Franela<small>FINANZAS DE CASA</small></span></a>
      <span className="overline">ACCESO PRIVADO</span>
      <h1>Inicia sesión<br/>para ver vuestras finanzas.</h1>
      <p>Conecta tu cuenta de Workspace para consultar la spreadsheet configurada. El acceso se limita a usuarios autorizados y solo lectura.</p>
      {availableYears.length > 0 && <label className="month-control gate-year"><span>HOJA</span><select aria-label="Año de gastos" value={year} onChange={event => setYear(Number(event.target.value))}>{availableYears.map(optionYear => <option key={optionYear} value={optionYear}>GASTOS {optionYear}</option>)}</select></label>}
      {appsScriptUrl && <button className="google-signin" onClick={authorizeAppsScript} disabled={loading}><span className="google-g">G</span>Autorizar con Google Workspace</button>}
      {!appsScriptUrl && <div className="setup-message" role="status"><strong>Falta desplegar Apps Script</strong><span>Despliega el script de la carpeta <code>apps-script</code> como Web App para tu organización y añade su URL `/exec` en <code>VITE_GOOGLE_APPS_SCRIPT_URL</code>.</span></div>}
      {appsScriptUrl && <button className="google-signin connect-sheet" onClick={() => void syncSheet()} disabled={loading}><RefreshCw size={16} className={loading ? 'spin' : ''}/>{loading ? 'Abriendo conexión segura…' : 'Cargar spreadsheet'}</button>}
      {status && <p className="login-status" role="alert">{status}</p>}
      <a className="gate-sheet-link" href={sheetUrl} target="_blank" rel="noreferrer">Spreadsheet configurada <ExternalLink size={13}/></a>
      <small className="privacy-caption">La hoja solo se lee con tu sesión de Google Workspace. Los datos se mantienen en memoria mientras usas el dashboard.</small>
    </section>
  </main>;

  return <div className="finance-app">
    <aside className="finance-sidebar">
      <a className="finance-brand" href="#resumen" onClick={() => setView('resumen')}><span className="brand-symbol">f</span><span>Franela<small>FINANZAS DE CASA</small></span></a>
      <span className="side-caption">TU ESPACIO</span>
      <nav className="finance-nav" aria-label="Navegación principal">
        <button className={view === 'resumen' ? 'selected' : ''} onClick={() => setView('resumen')}><LayoutDashboard size={18}/>Resumen mensual</button>
        <button className={view === 'anual' ? 'selected' : ''} onClick={() => setView('anual')}><ChartNoAxesCombined size={18}/>Resumen anual</button>
        <button className={view === 'categorias' ? 'selected' : ''} onClick={() => setView('categorias')}><ChartNoAxesCombined size={18}/>Categorías</button>
        <button className={view === 'ahorros' ? 'selected' : ''} onClick={() => { setView('ahorros'); if (!savingsGroups.length) void syncSavings(); }}><PiggyBank size={18}/>Ahorros</button>
        <button className={view === 'autonomos' ? 'selected' : ''} onClick={() => { setView('autonomos'); if (!autonomosLoaded) void syncAutonomos(); }}><BriefcaseBusiness size={18}/>Autónomos</button>
      </nav>
      <div className="side-source"><span className={`source-led ${loading ? 'syncing' : status.includes('Actualizada') ? 'connected' : status ? 'disconnected' : ''}`}/><div><strong>Hoja financiera</strong><small>{loading ? 'Sincronizando…' : status.includes('Actualizada') ? 'Conectada a Google Sheets' : 'Datos en memoria de sesión'}</small></div></div>
    </aside>

    <main className="finance-main">
      <header className="finance-topbar"><span>Finanzas personales <span>/</span> {pageTitle}</span><span className="topbar-date">HOJA <strong>{view === 'autonomos' ? `AUTÓNOMOS ${autonomosYear}` : `GASTOS ${year}`}</strong></span></header>
      <div className={`finance-content ${view === 'ahorros' ? 'savings-page' : ''}`}>
        <section className="finance-heading">
          <div><span className="overline">FRANELA · {view === 'autonomos' ? 'GESTIÓN PROFESIONAL' : 'CONTROL DEL HOGAR'}</span><h1>{pageTitle}</h1><p>{view === 'anual' ? `Totales y distribución de GASTOS ${year}.` : view === 'categorias' ? 'Compara el gasto por categoría y su evolución.' : view === 'ahorros' ? 'Patrimonio, titulares y posiciones de ahorro.' : view === 'autonomos' ? 'Facturación, impuestos y cobros a partir de la fecha de emisión.' : 'Una lectura sencilla de vuestro dinero, mes a mes.'}</p></div>
          {view === 'autonomos' ? <div className="period-controls">
            <label className="month-control"><span>AÑO</span><select aria-label="Año de autónomos" value={autonomosYear} onChange={event => setAutonomosYear(Number(event.target.value))}>{autonomosYears.map(optionYear => <option key={optionYear} value={optionYear}>{optionYear}</option>)}</select></label>
            <label className="month-control"><span>MES</span><select aria-label="Mes de autónomos" value={autonomosMonth} onChange={event => setAutonomosMonth(event.target.value)}><option value="all">Todo el año</option>{months.map((name, index) => <option key={name} value={String(index + 1).padStart(2, '0')}>{name.charAt(0).toLocaleUpperCase('es') + name.slice(1)}</option>)}</select></label>
            <button className="icon-btn" aria-label="Actualizar autónomos" title="Actualizar autónomos" onClick={() => void syncAutonomos()} disabled={loading}><RefreshCw size={16} className={loading ? 'spin' : ''}/></button>
          </div> : view !== 'ahorros' && <div className="period-controls">
            {view === 'anual' ? <label className="month-control"><span>AÑO</span><select aria-label="Año del resumen anual" value={year} onChange={event => void syncSheet(Number(event.target.value))}>{availableYears.map(optionYear => <option key={optionYear} value={optionYear}>GASTOS {optionYear}</option>)}</select></label> : <>
              <details className="multi-filter"><summary>{selectedYears.length} {selectedYears.length === 1 ? 'año' : 'años'}</summary><div className="multi-options" aria-label="Seleccionar hojas anuales">{Array.from(new Set([...availableYears, ...selectedYears])).sort((a, b) => a - b).map(optionYear => <label key={optionYear}><input type="checkbox" checked={selectedYears.includes(optionYear)} onChange={() => void toggleYear(optionYear)}/><span>GASTOS {optionYear}</span></label>)}</div></details>
              {view !== 'categorias' && <label className="month-control"><span>MES</span><select aria-label="Mes del resumen" value={monthIndex} onChange={event => setMonthIndex(Number(event.target.value))}>{months.map((name, index) => <option key={name} value={index}>{name.charAt(0).toLocaleUpperCase('es') + name.slice(1)}</option>)}</select></label>}
            </>}
          </div>}
        </section>

        {view === 'autonomos' ? <>
          <div className="autonomos-section-heading"><span>INGRESOS</span><small>Base imponible y cobros del periodo seleccionado</small></div>
          <section className="finance-kpis autonomos-kpis" aria-label="Ingresos de autónomos">
            <article className="kpi autonomos-kpi autonomos-billed"><div className="kpi-label"><span>Total facturado</span><FileText size={17}/></div><strong>{money(autonomosTotals.billed)}</strong><small>{autonomosFiltered.length} facturas · base imponible</small></article>
            <article className="kpi autonomos-kpi autonomos-paid"><div className="kpi-label"><span>Total cobrado</span><TrendingUp size={17}/></div><strong>{money(autonomosTotals.paid)}</strong><small>Base de facturas pagadas · sin IRPF ni IVA</small></article>
            <article className="kpi autonomos-kpi autonomos-pending"><div className="kpi-label"><span>Pendiente de cobro</span><TrendingDown size={17}/></div><strong>{money(autonomosTotals.billed - autonomosTotals.paid)}</strong><small>Facturado menos cobrado</small></article>
            <article className="kpi autonomos-kpi autonomos-tax"><div className="kpi-label"><span>IRPF aplicado</span><BriefcaseBusiness size={17}/></div><strong>{money(autonomosTotals.irpf)}</strong><small>15% incluido en las facturas</small></article>
            <article className="kpi autonomos-kpi autonomos-vat tax-pending"><div className="kpi-label"><span>IRPF pendiente</span><TrendingDown size={17}/></div><strong>{money(irpfPending)}</strong><small>20,9% de facturado menos gastos</small></article>
          </section>
          <div className="autonomos-section-heading"><span>GASTOS Y RESULTADO</span><small>Gastos, impuestos y EBITDA del periodo seleccionado</small></div>
          <section className="finance-kpis autonomos-kpis" aria-label="Gastos y resultado de autónomos">
            <article className="kpi autonomos-kpi autonomos-expense"><div className="kpi-label"><span>Total gastado</span><TrendingDown size={17}/></div><strong>{money(totalSpent)}</strong><small>Desde GASTOS DE</small></article>
            <article className="kpi autonomos-kpi autonomos-tax"><div className="kpi-label"><span>Total impuestos</span><BriefcaseBusiness size={17}/></div><strong>{money(totalTaxes)}</strong><small>IRPF aplicado + pendiente · sin IVA</small></article>
            <article className="kpi autonomos-kpi autonomos-ebitda"><div className="kpi-label"><span>EBITDA facturado</span><ChartNoAxesCombined size={17}/></div><strong>{money(ebitdaBilled)}</strong><small>Facturado − IRPF − gastos</small></article>
          </section>
          <div className="autonomos-section-heading"><span>IVA</span><small>Situación del IVA de las facturas</small></div>
          <section className="finance-kpis autonomos-kpis" aria-label="IVA de autónomos">
            <article className="kpi autonomos-kpi autonomos-paid"><div className="kpi-label"><span>IVA total</span><FileText size={17}/></div><strong>{money(autonomosTotals.iva)}</strong><small>Total repercutido</small></article>
            <article className="kpi autonomos-kpi autonomos-paid"><div className="kpi-label"><span>IVA pagado</span><FileText size={17}/></div><strong>{money(autonomosTotals.ivaPaid)}</strong><small>Estado IVA = Pagado</small></article>
            <article className="kpi autonomos-kpi autonomos-pending tax-pending"><div className="kpi-label"><span>IVA pendiente</span><TrendingDown size={17}/></div><strong>{money(autonomosTotals.ivaPending)}</strong><small>Estado IVA pendiente</small></article>
          </section>
          <section className="finance-panel autonomos-table-panel">
            <div className="panel-title"><div><span className="overline">FACTURAS · {autonomosMonth === 'all' ? `AÑO ${autonomosYear}` : `${months[Number(autonomosMonth) - 1].toLocaleUpperCase('es')} ${autonomosYear}`}</span><h2>Detalle de facturas</h2></div><span className="row-count">{autonomosFiltered.length} registros</span></div>
            <div className="detail-table-wrap"><table className="detail-table autonomos-table"><thead><tr><th>Cliente</th><th>Factura</th><th>Emisión</th><th className="amount-cell">Facturado</th><th className="amount-cell">IRPF</th><th className="amount-cell">IVA</th><th>Estado IVA</th><th>Estado factura</th></tr></thead><tbody>{autonomosFiltered.slice().sort((a, b) => b.issueDate.localeCompare(a.issueDate)).map(invoice => <tr key={`${invoice.number}-${invoice.issueDate}`}><td><strong>{invoice.client}</strong><small>{invoice.clientId}</small></td><td>{invoice.number}</td><td>{new Date(`${invoice.issueDate}T12:00:00`).toLocaleDateString('es-ES')}</td><td className="amount-cell">{money(invoice.billed)}</td><td className="amount-cell">{money(invoice.irpf)}</td><td className="amount-cell">{money(invoice.iva)}</td><td><span className={`type-tag ${/pagad/i.test(invoice.ivaStatus) ? 'income' : ''}`}>{invoice.ivaStatus || 'Pendiente'}</span></td><td><span className={`type-tag ${/pagad/i.test(invoice.invoiceStatus) ? 'income' : ''}`}>{invoice.invoiceStatus || 'Pendiente'}</span></td></tr>)}</tbody></table></div>
            {!autonomosFiltered.length && <div className="chart-empty">No hay facturas para el periodo seleccionado.</div>}
          </section>
          {status && <p className={status.startsWith('Actualizado') ? 'import-status success' : 'import-status'} role="status">{status}</p>}
        </> : view === 'ahorros' ? <>
          <section className="savings-overview" aria-label="Resumen del patrimonio ahorrado">
            <article className="savings-total"><span className="overline">PATRIMONIO TOTAL</span><strong>{money(totalSavings)}</strong><small>Suma de todas las posiciones</small></article>
            {savingsGroups.map((group, index) => <article className="savings-owner" key={group.name}><i className="savings-owner-mark" style={{ background: colors[index % colors.length] }}/><div><span>{group.name}</span><strong>{money(group.total)}</strong><div className="savings-owner-positions">{group.positions.filter(position => !(/conjunto/i.test(group.name) && /^(total|total liquido|total acciones)$/i.test(position.name.trim()))).map(position => <div key={`${group.name}-${position.name}`}><span>{position.name}</span><b>{money(position.amount)}</b></div>)}</div></div><small>{totalSavings ? `${(group.total / totalSavings * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%` : '0 %'}</small></article>)}
          </section>
          <section className="savings-content-grid">
            <article className="finance-panel savings-breakdown"><div className="panel-title"><div><span className="overline">DISTRIBUCIÓN</span><h2>Saldo por titular</h2></div><button className="icon-btn" aria-label="Actualizar ahorros" title="Actualizar ahorros" onClick={() => void syncSavings()} disabled={loading}><RefreshCw size={16} className={loading ? 'spin' : ''}/></button></div>{savingsGroups.length ? <div className="savings-donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={savingsGroups} dataKey="total" nameKey="name" innerRadius={65} outerRadius={96} paddingAngle={3} stroke="none">{savingsGroups.map((group, index) => <Cell key={group.name} fill={colors[index % colors.length]}/>)}</Pie><Tooltip formatter={value => money(Number(value))}/><Legend verticalAlign="bottom" iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 9 }}/></PieChart></ResponsiveContainer><div className="savings-donut-center"><strong>{money(totalSavings)}</strong><small>patrimonio total</small></div></div> : <div className="chart-empty">Cargando AHORROS…</div>}</article>
          </section>
          {status && <p className={status.startsWith('Actualizado') ? 'import-status success' : 'import-status'} role="status">{status}</p>}
        </> : view === 'categorias' ? <>
          <section className="category-kpi-grid" aria-label="Media mensual de gasto por categoría">
            {categoryTotals.filter(item => item.total !== 0).map(item => <article className="category-kpi" key={item.label} style={{ '--category-color': item.color } as CSSProperties}>
              <div className="category-kpi-heading"><i/><strong>{item.label}</strong></div>
              <div className="category-kpi-values"><b>{money(item.total)}</b></div>
              <small>{money(item.monthlyAverage)} media mensual · {totalCategoryExpenses ? `${(item.total / totalCategoryExpenses * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 })}% del total de gastos` : '0 % del total de gastos'}</small>
            </article>)}
            {categoryTotals.every(item => item.total === 0) && <div className="finance-panel category-empty">Carga las hojas de los años que quieres comparar para ver sus categorías.</div>}
          </section>
          <section className="finance-panel category-trend-panel">
            <div className="panel-title category-trend-heading"><div><span className="overline">COMPARATIVA MENSUAL · {selectedYears.slice().sort().join(' / ')}</span><h2>Evolución por categoría</h2></div><label className="category-select"><span>CATEGORÍA</span><select aria-label="Categoría a comparar" value={activeCategory} onChange={event => setSelectedCategory(event.target.value)}>{categoryNames.map(category => <option key={category} value={category}>{category}</option>)}</select></label></div>
            {activeCategory && selectedYearRows.length ? <div className="category-line-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={categoryLineData} margin={{ top: 12, right: 12, left: -12, bottom: 0 }}><CartesianGrid vertical={false} stroke="#e9eee9"/><XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: '#82918a', fontSize: 11 }}/><YAxis tickLine={false} axisLine={false} tick={{ fill: '#82918a', fontSize: 10 }} tickFormatter={value => `${Math.round(Number(value))} €`}/><Tooltip formatter={value => money(Number(value))}/><Legend verticalAlign="top" align="right" iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 10, paddingBottom: 12 }}/>{selectedYearRows.map((entry, index) => <Line key={entry.year} type="monotone" dataKey={String(entry.year)} name={`GASTOS ${entry.year}`} stroke={colors[(index + 2) % colors.length]} strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }}/>)}</LineChart></ResponsiveContainer></div> : <div className="chart-empty">Selecciona al menos una hoja anual con datos.</div>}
            <p className="chart-caption">La media mensual se calcula sobre los meses del año completo. Marca varios años para comparar sus líneas.</p>
          </section>
        </> : view === 'anual' ? <>
          <section className="finance-kpis monthly-kpis annual-kpis" aria-label={`Totales anuales de ${year}`}>
            <article className="kpi kpi-income"><div className="kpi-label"><span>Ingresos totales</span><TrendingUp size={17}/></div><strong>{money(annualIncome)}</strong><small>Total de enero a diciembre</small></article>
            <article className="kpi kpi-expense kpi-expense-breakdown"><div className="kpi-label"><span>Gastos anuales</span><TrendingDown size={17}/></div><strong>{money(annualExpenses)}</strong><small>{annualPercent(annualExpenses).toLocaleString('es-ES', { maximumFractionDigits: 1 })}% de los ingresos</small><div className="expense-sub-kpis">{annualExpenseBreakdown.map(item => <div key={item.label}><span>{item.label}</span><b>{money(item.amount)} · {expensePercent(item.amount).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%</b></div>)}</div></article>
            <article className="kpi kpi-saving kpi-savings-breakdown"><div className="kpi-label"><span>Ahorro anual</span><PiggyBank size={17}/></div><strong>{money(annualSavings)}</strong><small>{annualPercent(annualSavings).toLocaleString('es-ES', { maximumFractionDigits: 1 })}% de los ingresos</small><div className="savings-sub-kpis">{annualSavingsBreakdown.map(item => <div key={item.label}><span>{item.label}</span><b>{money(item.amount)} · {savingsPercent(item.amount).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%</b></div>)}</div></article>
            <article className="kpi kpi-investment kpi-savings-breakdown"><div className="kpi-label"><span>Inversión anual</span><ChartNoAxesCombined size={17}/></div><strong>{money(annualInvestment)}</strong><small>{annualPercent(annualInvestment).toLocaleString('es-ES', { maximumFractionDigits: 1 })}% de los ingresos</small><div className="savings-sub-kpis">{annualInvestmentBreakdown.map(item => <div key={item.label}><span>{item.label}</span><b>{money(item.amount)} · {investmentPercent(item.amount).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%</b></div>)}</div></article>
          </section>
          <section className="chart-layout annual-layout">
            <article className="finance-panel trend-panel"><div className="panel-title"><div><span className="overline">GASTOS {year} · EVOLUCIÓN</span><h2>Flujo anual por mes</h2></div><span className="legend-chip"><i/> EUR</span></div><div className="annual-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={yearlyChart} margin={{ top: 12, right: 8, left: -12, bottom: 0 }} barGap={3}><CartesianGrid vertical={false} stroke="#e9eee9"/><XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fill: '#82918a', fontSize: 11 }}/><YAxis tickLine={false} axisLine={false} tick={{ fill: '#82918a', fontSize: 10 }} tickFormatter={value => `${Math.round(Number(value) / 1000)}k`}/><Tooltip formatter={value => money(Number(value))}/><Legend verticalAlign="top" align="right" iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 10, paddingBottom: 12 }}/><Bar dataKey="ingresos" name="Ingresos" fill="#187c68" radius={[3, 3, 0, 0]} maxBarSize={20}/><Bar dataKey="gastos" name="Gastos" fill="#e6a751" radius={[3, 3, 0, 0]} maxBarSize={20}/><Bar dataKey="ahorro" name="Ahorro" fill="#8195bd" radius={[3, 3, 0, 0]} maxBarSize={20}/><Bar dataKey="inversion" name="Inversión" fill="#9b79a7" radius={[3, 3, 0, 0]} maxBarSize={20}/></BarChart></ResponsiveContainer></div></article>
            <article className="finance-panel category-panel"><div className="panel-title"><div><span className="overline">GASTOS {year} · CATEGORÍAS</span><h2>En qué se gastó</h2></div></div>{annualSpending.length ? <><div className="donut-chart"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={annualSpending.slice(0, 7)} dataKey="value" nameKey="name" innerRadius={58} outerRadius={83} paddingAngle={2} stroke="none">{annualSpending.slice(0, 7).map(item => <Cell key={item.name} fill={item.fill}/>)}</Pie><Tooltip formatter={value => money(Number(value))}/></PieChart></ResponsiveContainer><div className="donut-center"><strong>{money(annualExpenses)}</strong><small>gasto anual</small></div></div><div className="category-legend">{annualSpending.slice(0, 5).map(item => <div key={item.name}><span><i style={{ background: item.fill }}/>{item.name}</span><strong>{money(item.value)} · {expensePercent(item.value).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%</strong></div>)}</div></> : <div className="chart-empty">Sin gastos registrados este año.</div>}</article>
          </section>
        </> : <>
          <section className="finance-kpis monthly-kpis" aria-label="Indicadores del mes">
            <article className="kpi kpi-income kpi-income-breakdown"><div className="kpi-label"><span>Ingresos totales</span><TrendingUp size={17}/></div><strong>{money(income)}</strong><div className="income-sub-kpis">{incomeContributions.map(item => <div key={item.rowNumber}><span>{item.label}</span><b>{money(item.amount)}</b></div>)}</div></article>
            <article className="kpi kpi-expense kpi-expense-breakdown"><div className="kpi-label"><span>Gastos</span><TrendingDown size={17}/></div><strong>{money(expenses)}</strong><small>Gasto total registrado</small><div className="expense-sub-kpis">{monthlyExpenseBreakdown.map(item => <div key={item.label}><span>{item.label}</span><b>{money(item.amount)} · {monthlyPercent(item.amount, expenses).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%</b></div>)}</div></article>
            <article className="kpi kpi-saving kpi-savings-breakdown"><div className="kpi-label"><span>Ahorro</span><PiggyBank size={17}/></div><strong className={savings < 0 ? 'negative' : ''}>{money(savings)}</strong><small>Ahorro total registrado</small><div className="savings-sub-kpis">{monthlySavingsBreakdown.map(item => <div key={item.label}><span>{item.label}</span><b>{money(item.amount)} · {monthlyPercent(item.amount, savings).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%</b></div>)}</div></article>
            <article className="kpi kpi-investment kpi-savings-breakdown"><div className="kpi-label"><span>Inversión</span><ChartNoAxesCombined size={17}/></div><strong>{money(investment)}</strong><small>Inversión total registrada</small><div className="savings-sub-kpis">{monthlyInvestmentBreakdown.map(item => <div key={item.label}><span>{item.label}</span><b>{money(item.amount)} · {monthlyPercent(item.amount, investment).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%</b></div>)}</div></article>
          </section>

          <section className="chart-layout">
            <article className="finance-panel trend-panel"><div className="panel-title"><div><span className="overline">VISTA ANUAL</span><h2>Ingresos, gastos, ahorro e inversión</h2></div><span className="legend-chip"><i/> EUR</span></div><div className="annual-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={monthlyChart} margin={{ top: 12, right: 8, left: -12, bottom: 0 }} barGap={4}><CartesianGrid vertical={false} stroke="#e9eee9"/><XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fill: '#82918a', fontSize: 11 }}/><YAxis tickLine={false} axisLine={false} tick={{ fill: '#82918a', fontSize: 10 }} tickFormatter={value => `${Math.round(Number(value) / 1000)}k`}/><Tooltip formatter={value => money(Number(value))} contentStyle={{ border: '1px solid #e5ebe5', borderRadius: 8, fontSize: 12 }}/><Legend verticalAlign="top" align="right" iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, paddingBottom: 12 }}/><Bar dataKey="ingresos" name="Ingresos" fill="#187c68" radius={[3, 3, 0, 0]} maxBarSize={24}/><Bar dataKey="gastos" name="Gastos" fill="#e6a751" radius={[3, 3, 0, 0]} maxBarSize={24}/><Bar dataKey="ahorro" name="Ahorrado" fill="#8195bd" radius={[3, 3, 0, 0]} maxBarSize={24}/><Bar dataKey="inversion" name="Inversión" fill="#9b79a7" radius={[3, 3, 0, 0]} maxBarSize={24}/></BarChart></ResponsiveContainer></div><p className="chart-caption">Los importes se calculan con el desglose de gastos, ahorro e inversión del mes.</p></article>
            <article className="finance-panel category-panel"><div className="panel-title"><div><span className="overline">{months[monthIndex].toLocaleUpperCase('es')} · DISTRIBUCIÓN</span><h2>¿A dónde va?</h2></div></div>{spending.length ? <><div className="donut-chart"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={spending.slice(0, 7)} dataKey="value" nameKey="name" innerRadius={58} outerRadius={83} paddingAngle={2} stroke="none">{spending.slice(0, 7).map(item => <Cell key={item.name} fill={item.fill}/>)}</Pie><Tooltip formatter={value => money(Number(value))}/></PieChart></ResponsiveContainer><div className="donut-center"><strong>{money(expenses)}</strong><small>total gastos</small></div></div><div className="category-legend">{spending.slice(0, 5).map(item => <div key={item.name}><span><i style={{ background: item.fill }}/>{item.name}</span><strong>{money(item.value)}</strong></div>)}</div></> : <div className="chart-empty">Sin gastos para este mes.</div>}</article>
          </section>

        </>}
        <footer className="finance-footer"><span>Franela <i/> Apps Script · {rows.length} filas</span><button onClick={() => void syncSheet()} disabled={loading}><RefreshCw size={13} className={loading ? 'spin' : ''}/>{loading ? 'Actualizando' : 'Actualizar hoja'}</button></footer>
      </div>
    </main>
  </div>;
}
