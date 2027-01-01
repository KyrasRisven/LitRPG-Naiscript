export const UI_THEME = {
  primaryBtn: { backgroundColor: 'textHeadings', color: 'bg0', fontWeight: '600', borderRadius: '4px' },
  accentBtn: { border: '1px solid textHeadings', backgroundColor: 'bg2', color: 'textHeadings', fontWeight: '600', borderRadius: '4px' },
  secondaryBtn: { backgroundColor: 'bg1', opacity: '0.9', borderRadius: '4px' },
  dangerBtn: { border: '1px solid rgba(255,95,95,0.45)', color: 'rgba(255,140,140,0.95)', borderRadius: '4px' },
  card: { backgroundColor: 'bg1', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', padding: '6px 8px', marginBottom: '5px' },
  warnBox: { backgroundColor: 'rgba(255,190,85,0.12)', borderLeft: '3px solid warning', borderRadius: '4px', padding: '4px 7px', marginBottom: '5px' },
};

export const UI_FONT = {
  xxs: '0.72em',   // was 0.6em
  xs: '0.74em',    // was 0.62em
  sm: '0.76em',    // was 0.64em
  md: '0.78em',    // was 0.66em
  base: '0.8em',   // was 0.68em
  body: '0.82em',  // was 0.7em
  lead: '0.84em',  // was 0.72em
  sub: '0.9em',    // was 0.78em
  title: '0.92em', // was 0.8em
};

export function uiText(text: string, style: Record<string, any> = {}): any {
  return { type: 'text', text, style };
}

export function uiBtn(
  text: string,
  callback: (() => any) | undefined,
  style: Record<string, any> = UI_THEME.secondaryBtn,
  opts?: { disabled?: boolean; disableWhileCallbackRunning?: boolean }
): any {
  const isDisabled = Boolean(opts?.disabled);
  return {
    type: 'button',
    text,
    style,
    ...(isDisabled ? { disabled: true } : {}),
    ...(opts?.disableWhileCallbackRunning ? { disableWhileCallbackRunning: true } : {}),
    ...(!isDisabled && callback ? { callback } : {}),
  };
}

export function uiRow(content: any[], style: Record<string, any> = {}): any {
  return { type: 'row', style, content };
}

export function uiCol(content: any[], style: Record<string, any> = {}): any {
  return { type: 'column', style, content };
}

export function uiBox(content: any[], style: Record<string, any> = UI_THEME.card): any {
  return { type: 'container', style, content };
}

export function uiSection(title: string, content: any[], storageKey: string, initiallyCollapsed = false): any {
  return { type: 'collapsibleSection', title, storageKey, initiallyCollapsed, content };
}

export function uiBar(label: string, cur: number, max: number, color = 'textHeadings'): any {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((cur / max) * 100))) : 0;
  return uiRow(
    [
      uiText(label, { fontSize: UI_FONT.lead, width: '80px' }),
      {
        type: 'container',
        style: { flex: '1', height: '8px', backgroundColor: 'bg2', borderRadius: '4px', overflow: 'hidden' },
        content: [{ type: 'container', style: { width: `${pct}%`, height: '100%', backgroundColor: color }, content: [] }],
      },
      uiText(`${cur}/${max}`, { fontSize: UI_FONT.body, marginLeft: '6px' }),
    ],
    { alignItems: 'center', marginBottom: '3px' }
  );
}

export function uiClockPips(label: string, cur: number, max: number, onDelta?: (d: number) => any): any {
  const safeMax = Math.max(1, Math.min(12, Math.floor(max)));
  const filled = Math.max(0, Math.min(safeMax, Math.floor(cur)));
  const pips = `${'●'.repeat(filled)}${'○'.repeat(safeMax - filled)} ${filled}/${safeMax}`;
  return uiRow(
    [
      uiText(`${label} ${pips}`, { fontSize: UI_FONT.lead, flex: '1' }),
      uiBtn('+', () => onDelta?.(1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.base, padding: '1px 6px' }),
      uiBtn('-', () => onDelta?.(-1), { ...UI_THEME.secondaryBtn, fontSize: UI_FONT.base, padding: '1px 6px' }),
    ],
    { alignItems: 'center', marginBottom: '3px' }
  );
}
