import * as ExcelJS from 'exceljs';
import { DB_TEAM_CODES, mapDbTeamToFrontend } from '../constants';
import type {
  AdmissionReportResponse,
  AdmissionReportTeamEntry,
  CTUTeam,
  ReportPeriodPreset,
  UserRole
} from '../types';
import { isAdminRole } from './adminService';

export const RIYADH_TIMEZONE = 'Asia/Riyadh';

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const FORMULA_TRIGGER_REGEX = /^[=+\-@\t\r]/;

const pad2 = (value: number): string => String(value).padStart(2, '0');

const formatUtcCalendarDate = (date: Date): string =>
  `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;

export const isValidCalendarDate = (value: string): boolean => {
  const match = ISO_DATE_REGEX.exec(value.trim());
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day
  );
};

export const validateReportDateRange = (startDate: string, endDate: string): string | null => {
  const start = startDate.trim();
  const end = endDate.trim();

  if (!start || !end) {
    return 'Both start date and end date are required.';
  }
  if (!isValidCalendarDate(start) || !isValidCalendarDate(end)) {
    return 'Please select valid calendar dates in YYYY-MM-DD format.';
  }
  if (start > end) {
    return 'Start date cannot be after end date.';
  }
  return null;
};

export const getRiyadhTodayParts = (
  now: Date = new Date()
): { year: number; month: number; day: number } => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: RIYADH_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);

  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const day = Number(parts.find((p) => p.type === 'day')?.value);

  return { year, month, day };
};

export const getRiyadhDateString = (offsetDays: number = 0, now: Date = new Date()): string => {
  const { year, month, day } = getRiyadhTodayParts(now);
  const utcDate = new Date(Date.UTC(year, month - 1, day + offsetDays));
  return formatUtcCalendarDate(utcDate);
};

/**
 * Computes reporting date ranges in Asia/Riyadh timezone.
 * Calendar weeks run Sunday through Saturday.
 */
export const getReportPresetDateRange = (
  preset: Exclude<ReportPeriodPreset, 'custom'>,
  now: Date = new Date()
): { startDate: string; endDate: string } => {
  const { year, month, day } = getRiyadhTodayParts(now);
  const todayUtc = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = todayUtc.getUTCDay(); // 0 = Sunday ... 6 = Saturday

  switch (preset) {
    case 'this_week': {
      const sunday = new Date(Date.UTC(year, month - 1, day - dayOfWeek));
      const saturday = new Date(Date.UTC(year, month - 1, day - dayOfWeek + 6));
      return {
        startDate: formatUtcCalendarDate(sunday),
        endDate: formatUtcCalendarDate(saturday)
      };
    }

    case 'last_week': {
      const prevSunday = new Date(Date.UTC(year, month - 1, day - dayOfWeek - 7));
      const prevSaturday = new Date(Date.UTC(year, month - 1, day - dayOfWeek - 1));
      return {
        startDate: formatUtcCalendarDate(prevSunday),
        endDate: formatUtcCalendarDate(prevSaturday)
      };
    }

    case 'this_month': {
      const firstDay = new Date(Date.UTC(year, month - 1, 1));
      const lastDay = new Date(Date.UTC(year, month, 0));
      return {
        startDate: formatUtcCalendarDate(firstDay),
        endDate: formatUtcCalendarDate(lastDay)
      };
    }

    case 'last_month': {
      const prevMonthYear = month === 1 ? year - 1 : year;
      const prevMonth = month === 1 ? 12 : month - 1;
      const firstDay = new Date(Date.UTC(prevMonthYear, prevMonth - 1, 1));
      const lastDay = new Date(Date.UTC(prevMonthYear, prevMonth, 0));
      return {
        startDate: formatUtcCalendarDate(firstDay),
        endDate: formatUtcCalendarDate(lastDay)
      };
    }
  }
};

export const formatRiyadhTimestamp = (value: string | null | undefined): string => {
  if (!value) return '-';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '-';
  return `${parsed.toLocaleString('en-US', {
    timeZone: RIYADH_TIMEZONE,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })} (Asia/Riyadh)`;
};

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) for any user-controlled or text values.
 */
export const sanitizeSpreadsheetText = (
  raw: string | number | boolean | null | undefined
): string => {
  const str = raw === null || raw === undefined ? '' : String(raw);
  return FORMULA_TRIGGER_REGEX.test(str) ? `'${str}` : str;
};

export const sanitizeCsvCell = (
  raw: string | number | boolean | null | undefined
): string => {
  const safe = sanitizeSpreadsheetText(raw);
  return `"${safe.replace(/"/g, '""')}"`;
};

const toSafeCount = (value: unknown): number => {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
};

export const normalizeReportTeams = (
  report: AdmissionReportResponse
): AdmissionReportTeamEntry[] => {
  const byTeam = new Map<string, AdmissionReportTeamEntry>();
  for (const entry of report.teams ?? []) {
    byTeam.set(entry.team, entry);
  }

  return DB_TEAM_CODES.map((code) => {
    const found = byTeam.get(code);
    return {
      team: code,
      total_admissions: toSafeCount(found?.total_admissions),
      routine_ctu_admissions: toSafeCount(found?.routine_ctu_admissions),
      safety_admissions: toSafeCount(found?.safety_admissions),
      readmissions: toSafeCount(found?.readmissions),
      consultant_name:
        typeof found?.consultant_name === 'string' && found.consultant_name.trim()
          ? found.consultant_name.trim()
          : null
    };
  });
};

export const computeTeamGrandTotals = (
  entries: AdmissionReportTeamEntry[]
): {
  total_admissions: number;
  routine_ctu_admissions: number;
  safety_admissions: number;
  readmissions: number;
} =>
  entries.reduce(
    (acc, item) => {
      acc.total_admissions += toSafeCount(item.total_admissions);
      acc.routine_ctu_admissions += toSafeCount(item.routine_ctu_admissions);
      acc.safety_admissions += toSafeCount(item.safety_admissions);
      acc.readmissions += toSafeCount(item.readmissions);
      return acc;
    },
    {
      total_admissions: 0,
      routine_ctu_admissions: 0,
      safety_admissions: 0,
      readmissions: 0
    }
  );

export const hasHistoricalConsultantAttribution = (
  entries: AdmissionReportTeamEntry[]
): boolean =>
  entries.some(
    (entry) =>
      typeof entry.consultant_name === 'string' && entry.consultant_name.trim().length > 0
  );

export const buildReportCsvFilename = (startDate: string, endDate: string): string => {
  const safeStart = startDate.replace(/[^0-9A-Za-z_-]/g, '_');
  const safeEnd = endDate.replace(/[^0-9A-Za-z_-]/g, '_');
  return `ctuflow-admission-report-${safeStart}-to-${safeEnd}.csv`;
};

export const buildReportExcelFilename = (startDate: string, endDate: string): string => {
  const safeStart = startDate.replace(/[^0-9A-Za-z_-]/g, '_');
  const safeEnd = endDate.replace(/[^0-9A-Za-z_-]/g, '_');
  return `CTUFLOW_Admission_Report_${safeStart}_to_${safeEnd}.xlsx`;
};

const assertValidExportRequest = (params: {
  report: AdmissionReportResponse | null | undefined;
  authorizedRole: UserRole | null | undefined;
  selectedStartDate: string;
  selectedEndDate: string;
}): AdmissionReportResponse => {
  if (!isAdminRole(params.authorizedRole)) {
    throw new Error('Only Admin and Mega Admin accounts may export admission reports.');
  }

  const dateError = validateReportDateRange(params.selectedStartDate, params.selectedEndDate);
  if (dateError) {
    throw new Error(dateError);
  }

  if (!params.report) {
    throw new Error('No loaded report is available to export.');
  }

  if (
    params.report.start_date !== params.selectedStartDate ||
    params.report.end_date !== params.selectedEndDate
  ) {
    throw new Error(
      'The selected date range does not match the currently loaded report. Please generate the report before exporting.'
    );
  }

  return params.report;
};

export const buildReportCsvContent = (params: {
  report: AdmissionReportResponse;
  authorizedRole: UserRole | null | undefined;
  selectedStartDate: string;
  selectedEndDate: string;
  generatedBy?: string | null;
}): string => {
  const report = assertValidExportRequest(params);
  const teams = normalizeReportTeams(report);
  const grandTotals = computeTeamGrandTotals(teams);

  const rows: Array<Array<string | number>> = [
    ['CTUFLOW Admission Report'],
    ['Reporting period', `${report.start_date} to ${report.end_date}`],
    ['Timezone', report.timezone || RIYADH_TIMEZONE],
    ['Report generation date and time', formatRiyadhTimestamp(report.generated_at)],
    ['Generated by', params.generatedBy?.trim() || 'Administrator'],
    [],
    ['Summary Metric', 'Count'],
    ['Total admissions', toSafeCount(report.summary.total_admissions)],
    ['Total CTU admissions', toSafeCount(report.summary.ctu_admissions)],
    ['Total CDU admissions', toSafeCount(report.summary.cdu_admissions)],
    ['Routine CTU admissions', toSafeCount(report.summary.routine_ctu_admissions)],
    ['Safety admissions', toSafeCount(report.summary.safety_admissions)],
    ['Readmissions within 7 days', toSafeCount(report.summary.readmissions)],
    [],
    [
      'Team',
      'Total admissions',
      'Routine CTU admissions',
      'Safety admissions',
      'Readmissions within 7 days'
    ],
    ...teams.map((entry) => [
      mapDbTeamToFrontend(entry.team),
      entry.total_admissions,
      entry.routine_ctu_admissions,
      entry.safety_admissions,
      entry.readmissions
    ]),
    [
      'Grand Total',
      grandTotals.total_admissions,
      grandTotals.routine_ctu_admissions,
      grandTotals.safety_admissions,
      grandTotals.readmissions
    ]
  ];

  return rows.map((row) => row.map(sanitizeCsvCell).join(',')).join('\r\n');
};

const createExcelWorkbook = (): ExcelJS.Workbook => {
  const ns = ExcelJS as unknown as {
    Workbook?: typeof ExcelJS.Workbook;
    default?: { Workbook?: typeof ExcelJS.Workbook };
  };
  const WorkbookCtor = ns.Workbook ?? ns.default?.Workbook;
  if (!WorkbookCtor) {
    throw new Error('Excel export library failed to initialize.');
  }
  return new WorkbookCtor();
};

const NAVY_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF0F172A' }
};

const SUBHEADER_NAVY_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1E293B' }
};

const LIGHT_ALT_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF8FAFC' }
};

const WHITE_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFFFFFF' }
};

const TOTAL_ROW_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE2E8F0' }
};

const SAFETY_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFEF2F2' }
};

const READMISSION_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFFFBEB' }
};

const THIN_CELL_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
};

const TOTAL_ROW_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'medium', color: { argb: 'FF0F172A' } },
  left: { style: 'thin', color: { argb: 'FF94A3B8' } },
  bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
  right: { style: 'thin', color: { argb: 'FF94A3B8' } }
};

const getTeamExcelStyle = (
  team: CTUTeam | 'CDU'
): { fillArgb: string; textArgb: string } => {
  switch (team) {
    case 'CTU-A':
      return { fillArgb: 'FFEFF6FF', textArgb: 'FF2563EB' };
    case 'CTU-B':
      return { fillArgb: 'FFEEF2FF', textArgb: 'FF4F46E5' };
    case 'CTU-C':
      return { fillArgb: 'FFECFDF5', textArgb: 'FF059669' };
    case 'CTU-D':
      return { fillArgb: 'FFFFFBEB', textArgb: 'FFD97706' };
    case 'CTU-E':
      return { fillArgb: 'FFFAF5FF', textArgb: 'FF9333EA' };
    case 'CDU':
      return { fillArgb: 'FFECFEFF', textArgb: 'FF0F766E' };
    default:
      return { fillArgb: 'FFF1F5F9', textArgb: 'FF0F172A' };
  }
};

export const buildAdmissionReportWorkbook = async (params: {
  report: AdmissionReportResponse;
  authorizedRole: UserRole | null | undefined;
  selectedStartDate: string;
  selectedEndDate: string;
  generatedBy?: string | null;
}): Promise<ExcelJS.Workbook> => {
  const report = assertValidExportRequest(params);
  const normalizedTeams = normalizeReportTeams(report);
  const grandTotals = computeTeamGrandTotals(normalizedTeams);
  const includeConsultantColumn = hasHistoricalConsultantAttribution(normalizedTeams);

  const safeGeneratedBy = sanitizeSpreadsheetText(
    params.generatedBy?.trim() || 'Administrator'
  );
  const safePeriod = sanitizeSpreadsheetText(`${report.start_date} to ${report.end_date}`);
  const safeGeneratedAt = sanitizeSpreadsheetText(
    formatRiyadhTimestamp(report.generated_at)
  );

  const workbook = createExcelWorkbook();
  workbook.creator = 'CTUFLOW';
  workbook.created = new Date();

  // ============================================================================
  // Sheet 1 — Admission Summary
  // ============================================================================
  const summarySheet = workbook.addWorksheet('Admission Summary', {
    views: [{ state: 'frozen', ySplit: 8 }]
  });

  summarySheet.columns = [
    { key: 'label', width: 38 },
    { key: 'value', width: 42 }
  ];

  // Title banner
  summarySheet.mergeCells('A1:B1');
  const titleCell = summarySheet.getCell('A1');
  titleCell.value = 'CTUFLOW Admission Report';
  titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = NAVY_FILL;
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  summarySheet.getRow(1).height = 30;

  summarySheet.mergeCells('A2:B2');
  const subtitleCell = summarySheet.getCell('A2');
  subtitleCell.value = sanitizeSpreadsheetText(
    `Hospital Flow Summary · Timezone: ${report.timezone || RIYADH_TIMEZONE}`
  );
  subtitleCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FFE2E8F0' } };
  subtitleCell.fill = SUBHEADER_NAVY_FILL;
  subtitleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  summarySheet.getRow(2).height = 22;

  summarySheet.getRow(3).height = 10;

  const metadataRows: Array<[string, string]> = [
    ['Reporting period', safePeriod],
    ['Report generation date and time', safeGeneratedAt],
    ['Generated by', safeGeneratedBy]
  ];

  metadataRows.forEach(([label, val], idx) => {
    const rowNum = 4 + idx;
    const row = summarySheet.getRow(rowNum);
    row.height = 22;

    const c1 = row.getCell(1);
    const c2 = row.getCell(2);
    c1.value = label;
    c2.value = val;

    c1.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF334155' } };
    c2.font = { name: 'Calibri', size: 11, color: { argb: 'FF0F172A' } };
    c1.fill = idx % 2 === 0 ? LIGHT_ALT_FILL : WHITE_FILL;
    c2.fill = idx % 2 === 0 ? LIGHT_ALT_FILL : WHITE_FILL;
    c1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    c2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    c1.border = THIN_CELL_BORDER;
    c2.border = THIN_CELL_BORDER;
  });

  summarySheet.getRow(7).height = 12;

  // Summary table header (Row 8 — frozen above Row 9)
  const summaryHeaderRow = summarySheet.getRow(8);
  summaryHeaderRow.height = 25;
  summaryHeaderRow.getCell(1).value = 'Summary Metric';
  summaryHeaderRow.getCell(2).value = 'Admissions Count';
  [1, 2].forEach((colIdx) => {
    const cell = summaryHeaderRow.getCell(colIdx);
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = NAVY_FILL;
    cell.border = THIN_CELL_BORDER;
    cell.alignment = {
      vertical: 'middle',
      horizontal: colIdx === 2 ? 'right' : 'left',
      indent: colIdx === 1 ? 1 : 0
    };
  });

  const summaryMetrics: Array<{
    label: string;
    value: number;
    accentColor?: string;
    fill?: ExcelJS.Fill;
    bold?: boolean;
  }> = [
    {
      label: 'Total admissions',
      value: toSafeCount(report.summary.total_admissions),
      accentColor: 'FF0F172A',
      fill: TOTAL_ROW_FILL,
      bold: true
    },
    {
      label: 'Total CTU admissions',
      value: toSafeCount(report.summary.ctu_admissions),
      accentColor: 'FF2563EB'
    },
    {
      label: 'Total CDU admissions',
      value: toSafeCount(report.summary.cdu_admissions),
      accentColor: 'FF0F766E',
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFEFF' } }
    },
    {
      label: 'Routine CTU admissions',
      value: toSafeCount(report.summary.routine_ctu_admissions),
      accentColor: 'FF059669'
    },
    {
      label: 'Safety admissions',
      value: toSafeCount(report.summary.safety_admissions),
      accentColor: 'FFDC2626',
      fill: SAFETY_FILL,
      bold: true
    },
    {
      label: 'Readmissions within 7 days',
      value: toSafeCount(report.summary.readmissions),
      accentColor: 'FFB45309',
      fill: READMISSION_FILL,
      bold: true
    }
  ];

  summaryMetrics.forEach((metric, idx) => {
    const row = summarySheet.getRow(9 + idx);
    row.height = 23;
    const defaultFill = idx % 2 === 0 ? WHITE_FILL : LIGHT_ALT_FILL;
    const rowFill = metric.fill ?? defaultFill;

    const labelCell = row.getCell(1);
    const valCell = row.getCell(2);

    labelCell.value = metric.label;
    valCell.value = metric.value;
    valCell.numFmt = '#,##0';

    labelCell.font = {
      name: 'Calibri',
      size: 11,
      bold: Boolean(metric.bold),
      color: { argb: metric.accentColor ?? 'FF1E293B' }
    };
    valCell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: metric.accentColor ?? 'FF0F172A' }
    };
    labelCell.fill = rowFill;
    valCell.fill = rowFill;
    labelCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    valCell.alignment = { vertical: 'middle', horizontal: 'right' };
    labelCell.border = metric.bold ? TOTAL_ROW_BORDER : THIN_CELL_BORDER;
    valCell.border = metric.bold ? TOTAL_ROW_BORDER : THIN_CELL_BORDER;
  });

  // ============================================================================
  // Sheet 2 — Team Distribution
  // ============================================================================
  const teamSheet = workbook.addWorksheet('Team Distribution', {
    views: [{ state: 'frozen', ySplit: 4 }]
  });

  const colCount = includeConsultantColumn ? 6 : 5;
  const lastColLetter = includeConsultantColumn ? 'F' : 'E';

  teamSheet.columns = includeConsultantColumn
    ? [
        { key: 'team', width: 16 },
        { key: 'consultant', width: 28 },
        { key: 'total', width: 20 },
        { key: 'routine', width: 24 },
        { key: 'safety', width: 20 },
        { key: 'readmissions', width: 28 }
      ]
    : [
        { key: 'team', width: 16 },
        { key: 'total', width: 20 },
        { key: 'routine', width: 24 },
        { key: 'safety', width: 20 },
        { key: 'readmissions', width: 28 }
      ];

  teamSheet.mergeCells(`A1:${lastColLetter}1`);
  const teamTitleCell = teamSheet.getCell('A1');
  teamTitleCell.value = 'CTUFLOW Team Distribution';
  teamTitleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  teamTitleCell.fill = NAVY_FILL;
  teamTitleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  teamSheet.getRow(1).height = 30;

  teamSheet.mergeCells(`A2:${lastColLetter}2`);
  const teamSubCell = teamSheet.getCell('A2');
  teamSubCell.value = sanitizeSpreadsheetText(
    `Reporting period: ${report.start_date} to ${report.end_date} · Timezone: ${
      report.timezone || RIYADH_TIMEZONE
    }`
  );
  teamSubCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FFE2E8F0' } };
  teamSubCell.fill = SUBHEADER_NAVY_FILL;
  teamSubCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  teamSheet.getRow(2).height = 22;

  teamSheet.getRow(3).height = 10;

  // Table header (Row 4 — frozen above Row 5)
  const headers = includeConsultantColumn
    ? [
        'Team',
        'Consultant',
        'Total admissions',
        'Routine CTU admissions',
        'Safety admissions',
        'Readmissions within 7 days'
      ]
    : [
        'Team',
        'Total admissions',
        'Routine CTU admissions',
        'Safety admissions',
        'Readmissions within 7 days'
      ];

  const teamHeaderRow = teamSheet.getRow(4);
  teamHeaderRow.height = 26;
  headers.forEach((heading, idx) => {
    const colIdx = idx + 1;
    const isNumericCol = includeConsultantColumn ? colIdx >= 3 : colIdx >= 2;
    const cell = teamHeaderRow.getCell(colIdx);
    cell.value = heading;
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = NAVY_FILL;
    cell.border = THIN_CELL_BORDER;
    cell.alignment = {
      vertical: 'middle',
      horizontal: isNumericCol ? 'right' : 'left',
      indent: isNumericCol ? 0 : 1
    };
  });

  // Team rows (all 6 units)
  normalizedTeams.forEach((entry, rowOffset) => {
    const rowNum = 5 + rowOffset;
    const row = teamSheet.getRow(rowNum);
    row.height = 23;

    const teamLabel = mapDbTeamToFrontend(entry.team);
    const teamColors = getTeamExcelStyle(teamLabel);
    const zebraFill = rowOffset % 2 === 0 ? WHITE_FILL : LIGHT_ALT_FILL;

    const teamCell = row.getCell(1);
    teamCell.value = sanitizeSpreadsheetText(teamLabel);
    teamCell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: teamColors.textArgb }
    };
    teamCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: teamColors.fillArgb }
    };
    teamCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    teamCell.border = THIN_CELL_BORDER;

    let colCursor = 2;
    if (includeConsultantColumn) {
      const consultantCell = row.getCell(colCursor);
      consultantCell.value = sanitizeSpreadsheetText(entry.consultant_name ?? '-');
      consultantCell.font = { name: 'Calibri', size: 11, color: { argb: 'FF1E293B' } };
      consultantCell.fill = zebraFill;
      consultantCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      consultantCell.border = THIN_CELL_BORDER;
      colCursor += 1;
    }

    const totalCell = row.getCell(colCursor);
    totalCell.value = toSafeCount(entry.total_admissions);
    totalCell.numFmt = '#,##0';
    totalCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
    totalCell.fill = zebraFill;
    totalCell.alignment = { vertical: 'middle', horizontal: 'right' };
    totalCell.border = THIN_CELL_BORDER;

    const routineCell = row.getCell(colCursor + 1);
    routineCell.value = toSafeCount(entry.routine_ctu_admissions);
    routineCell.numFmt = '#,##0';
    routineCell.font = { name: 'Calibri', size: 11, color: { argb: 'FF334155' } };
    routineCell.fill = zebraFill;
    routineCell.alignment = { vertical: 'middle', horizontal: 'right' };
    routineCell.border = THIN_CELL_BORDER;

    const safetyCell = row.getCell(colCursor + 2);
    safetyCell.value = toSafeCount(entry.safety_admissions);
    safetyCell.numFmt = '#,##0';
    safetyCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFDC2626' } };
    safetyCell.fill = SAFETY_FILL;
    safetyCell.alignment = { vertical: 'middle', horizontal: 'right' };
    safetyCell.border = THIN_CELL_BORDER;

    const readmissionCell = row.getCell(colCursor + 3);
    readmissionCell.value = toSafeCount(entry.readmissions);
    readmissionCell.numFmt = '#,##0';
    readmissionCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFB45309' } };
    readmissionCell.fill = READMISSION_FILL;
    readmissionCell.alignment = { vertical: 'middle', horizontal: 'right' };
    readmissionCell.border = THIN_CELL_BORDER;
  });

  // Grand Total row
  const grandTotalRowNum = 5 + normalizedTeams.length;
  const grandTotalRow = teamSheet.getRow(grandTotalRowNum);
  grandTotalRow.height = 25;

  const gtLabelCell = grandTotalRow.getCell(1);
  gtLabelCell.value = 'Grand Total';
  gtLabelCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
  gtLabelCell.fill = TOTAL_ROW_FILL;
  gtLabelCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  gtLabelCell.border = TOTAL_ROW_BORDER;

  let gtColCursor = 2;
  if (includeConsultantColumn) {
    const gtConsultantCell = grandTotalRow.getCell(gtColCursor);
    gtConsultantCell.value = '';
    gtConsultantCell.fill = TOTAL_ROW_FILL;
    gtConsultantCell.border = TOTAL_ROW_BORDER;
    gtColCursor += 1;
  }

  const gtTotalValues: Array<{ val: number; color: string }> = [
    { val: grandTotals.total_admissions, color: 'FF0F172A' },
    { val: grandTotals.routine_ctu_admissions, color: 'FF0F172A' },
    { val: grandTotals.safety_admissions, color: 'FFDC2626' },
    { val: grandTotals.readmissions, color: 'FFB45309' }
  ];

  gtTotalValues.forEach((item, idx) => {
    const cell = grandTotalRow.getCell(gtColCursor + idx);
    cell.value = item.val;
    cell.numFmt = '#,##0';
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: item.color } };
    cell.fill = TOTAL_ROW_FILL;
    cell.alignment = { vertical: 'middle', horizontal: 'right' };
    cell.border = TOTAL_ROW_BORDER;
  });

  // Ensure grid lines remain visible for readability across viewers
  for (let c = 1; c <= colCount; c++) {
    teamSheet.getColumn(c).alignment = teamSheet.getColumn(c).alignment ?? { vertical: 'middle' };
  }

  return workbook;
};

export const generateAdmissionReportExcelBuffer = async (params: {
  report: AdmissionReportResponse;
  authorizedRole: UserRole | null | undefined;
  selectedStartDate: string;
  selectedEndDate: string;
  generatedBy?: string | null;
}): Promise<{ buffer: ArrayBuffer; filename: string }> => {
  const workbook = await buildAdmissionReportWorkbook(params);
  const rawBuffer = await workbook.xlsx.writeBuffer();
  const filename = buildReportExcelFilename(params.report.start_date, params.report.end_date);
  return {
    buffer: rawBuffer as ArrayBuffer,
    filename
  };
};

export const triggerBrowserFileDownload = (
  data: BlobPart,
  mimeType: string,
  filename: string
): void => {
  const blob = new Blob([data], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
};
