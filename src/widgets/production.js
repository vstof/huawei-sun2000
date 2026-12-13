// -----------------------------------------------------------------------------
// The production widget: one widget, three views (Day / Month / Year) switched
// by tab-like buttons, because Gladys has no tabs inside a widget and only one
// focal chart per content. Each view is a PERIOD, charted at the finer grain:
//
//   - Day:   the selected day, hour by hour (24 bars).
//   - Month: the selected month, day by day (one bar per observed day).
//   - Year:  the selected year, month by month (one bar per observed month).
//
// The period and its total share ONE big heading instead of a small value tile
// plus a chart title: same information, less vertical space in the card.
//
// Navigation is in-memory (back to the current period after a restart). Gladys
// allows 4 buttons per content: 3 view tabs + one step-back button. When the
// selected period is in the past, the ACTIVE tab becomes the "Next" button, so
// stepping forward needs no fifth button; clicking another tab switches view
// and returns to the current period.
// -----------------------------------------------------------------------------

import { monthLabelLong, dayLabel, round, dailySeries } from './shared.js';
import {
  dayTotal,
  hourlyFor,
  monthTotal,
  yearTotal,
  daysOfMonth,
  monthsOfYear,
  dataBounds,
  addDays,
  addMonths,
  dayDiff,
  localDate,
} from '../stats.js';

const VIEWS = ['day', 'month', 'year'];

const VIEW_TABS = {
  day: { en: 'Day', fr: 'Jour' },
  month: { en: 'Month', fr: 'Mois' },
  year: { en: 'Year', fr: 'Année' },
};

const VIEW_ICONS = {
  day: 'sunrise',
  month: 'calendar',
  year: 'bar-chart-2',
};

// The active tab doubles as the forward button while browsing the past.
const NEXT_LABELS = {
  day: { en: 'Next day', fr: 'Jour suivant' },
  month: { en: 'Next month', fr: 'Mois suivant' },
  year: { en: 'Next year', fr: 'Année suivante' },
};

const PERIOD_NAMES = {
  day: { en: 'day', fr: 'jour' },
  month: { en: 'month', fr: 'mois' },
  year: { en: 'year', fr: 'année' },
};

const PREVIOUS_TOASTS = {
  day: { en: 'Showing the previous day', fr: 'Jour précédent affiché' },
  month: { en: 'Showing the previous month', fr: 'Mois précédent affiché' },
  year: { en: 'Showing the previous year', fr: 'Année précédente affichée' },
};

const NEXT_TOASTS = {
  day: { en: 'Showing the next day', fr: 'Jour suivant affiché' },
  month: { en: 'Showing the next month', fr: 'Mois suivant affiché' },
  year: { en: 'Showing the next year', fr: 'Année suivante affichée' },
};

let productionView = 'day';
const periodOffset = new Map();

const offsetKey = (view) => `production:${view}`;
const offsetOf = (view) => periodOffset.get(offsetKey(view)) ?? 0;

/** Whole months between two YYYY-MM keys (b - a). */
function monthDiff(a, b) {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return by * 12 + bm - (ay * 12 + am);
}

/**
 * Clamp a period offset to [oldest recorded period, current period].
 * @param {string} view 'day' | 'month' | 'year'
 * @param {number} offset requested (<= 0)
 */
async function clampOffset(view, offset) {
  const bounds = await dataBounds();
  const now = new Date();
  const today = localDate();
  let min = 0;
  if (view === 'day') {
    min = bounds.firstDay ? -dayDiff(bounds.firstDay, today) : 0;
  } else if (view === 'month') {
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    min = bounds.firstMonth ? -monthDiff(bounds.firstMonth, currentMonth) : 0;
  } else {
    min = bounds.firstYear ? Number(bounds.firstYear) - now.getFullYear() : 0;
  }
  if (min > 0) min = 0;
  return Math.min(0, Math.max(min, offset));
}

/** One-step label of the current view, in both languages. */
function viewButtons(currentView, inPast) {
  // Each button carries its OWN action key: the core drops buttons sharing
  // an action key within one content ("duplicate action key").
  return VIEWS.map((view) => {
    const active = view === currentView;
    const forward = active && inPast;
    return {
      type: 'button',
      label: forward ? NEXT_LABELS[view] : VIEW_TABS[view],
      icon: forward ? 'chevron-right' : VIEW_ICONS[view],
      style: active ? 'primary' : 'secondary',
      action: { key: forward ? 'nav_next' : `view_${view}` },
    };
  });
}

export async function handleProductionAction(actionKey) {
  const requestedView = actionKey.startsWith('view_') ? actionKey.slice('view_'.length) : null;
  if (requestedView !== null && VIEWS.includes(requestedView)) {
    productionView = requestedView;
    periodOffset.set(offsetKey(productionView), 0);
    return finishAction('view');
  }
  const forward = actionKey === 'nav_next';
  const requested = offsetOf(productionView) + (forward ? 1 : -1);
  const clamped = await clampOffset(productionView, requested);
  const blocked = clamped !== requested;
  periodOffset.set(offsetKey(productionView), clamped);
  if (forward && blocked) {
    return finishAction('current');
  }
  return finishAction(blocked ? 'blocked' : forward ? 'next' : 'previous');
}

function finishAction(kind) {
  try {
    globalRefresh?.();
  } catch {
    // fire-and-forget
  }
  const viewLabels = PERIOD_NAMES[productionView];
  if (kind === 'view') {
    return {
      en: `Showing the ${viewLabels.en} view`,
      fr: `Vue ${viewLabels.fr} affichée`,
    };
  }
  if (kind === 'current') {
    return { en: 'Already showing the current period', fr: 'Période courante déjà affichée' };
  }
  if (kind === 'blocked') {
    return {
      en: 'No recorded data before this period',
      fr: 'Pas de données enregistrées avant cette période',
    };
  }
  if (kind === 'next') {
    return NEXT_TOASTS[productionView];
  }
  return PREVIOUS_TOASTS[productionView];
}

let globalRefresh = null;

export function setProductionRefresh(fn) {
  globalRefresh = fn;
}

/** Short number for the heading: at most one decimal, French uses a comma. */
function formatKwh(value, language) {
  const text = String(round(value, 1));
  return language === 'fr' ? text.replace('.', ',') : text;
}

/**
 * The single prominent line: period + total of that period. Replaces the old
 * value tile and chart title (both described the same thing in small text).
 */
function periodHeading(period, total) {
  const make = (language) => {
    const value = total === null
      ? language === 'fr'
        ? 'sans données'
        : 'no data'
      : `${formatKwh(total, language)} kWh`;
    return `${period[language] ?? period.en} · ${value}`;
  };
  return { en: make('en'), fr: make('fr') };
}

export async function productionWidget(gladys, { language = 'en' } = {}) {
  const view = productionView;
  const offset = await clampOffset(view, offsetOf(view));
  periodOffset.set(offsetKey(view), offset);
  const inPast = offset < 0;
  const components = [];

  let period;
  let seriesName;
  let points = [];
  let total = null;
  let caption = null;

  if (view === 'day') {
    const date = addDays(localDate(), offset);
    period = { en: dayLabel(date, 'en'), fr: dayLabel(date, 'fr') };
    seriesName = { en: 'Hourly production', fr: 'Production horaire' };
    const [dayTotalValue, hourly] = await Promise.all([dayTotal(date), hourlyFor(date)]);
    total = dayTotalValue;
    if (hourly) {
      points = hourly.map((kwh, hour) => ({
        t: `${date}T${String(hour).padStart(2, '0')}:00:00`,
        v: round(kwh),
      }));
    } else {
      caption = {
        en: `No hourly detail for ${dayLabel(date, 'en')}.`,
        fr: `Pas de détail horaire pour le ${dayLabel(date, 'fr')}.`,
      };
    }
  } else if (view === 'month') {
    // One bar per observed day of the selected month (honest gaps: days the
    // integration never read are absent, never invented as zero).
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const month = addMonths(currentMonth, offset);
    period = { en: monthLabelLong(month, 'en'), fr: monthLabelLong(month, 'fr') };
    seriesName = { en: 'Daily production', fr: 'Production quotidienne' };
    const [monthTotalValue, days] = await Promise.all([monthTotal(month), daysOfMonth(month)]);
    total = monthTotalValue;
    points = dailySeries(days, seriesName).points;
    if (days.length === 0) {
      caption = {
        en: `No recorded day for ${monthLabelLong(month, 'en')}.`,
        fr: `Aucun jour enregistré pour ${monthLabelLong(month, 'fr')}.`,
      };
    }
  } else {
    // One bar per observed month of the selected year.
    const currentYear = String(new Date().getFullYear());
    const year = String(Number(currentYear) + offset);
    period = { en: year, fr: year };
    seriesName = { en: 'Monthly production', fr: 'Production mensuelle' };
    const [yearTotalValue, months] = await Promise.all([yearTotal(year), monthsOfYear(year)]);
    total = yearTotalValue;
    points = months.map((entry) => ({ t: entry.month, v: round(entry.kwh) }));
    if (months.length === 0) {
      caption = {
        en: `No recorded month for ${year}.`,
        fr: `Aucun mois enregistré pour ${year}.`,
      };
    }
  }

  components.push({ type: 'text', variant: 'heading', text: periodHeading(period, total) });
  if (points.length > 0) {
    components.push({
      type: 'chart',
      chart_type: 'bar',
      unit: 'kWh',
      series: [{ name: seriesName, points }],
    });
  }
  if (caption) {
    components.push({ type: 'text', variant: 'caption', text: caption });
  }

  // Tab-like buttons (unique action keys) + one step back. While browsing
  // the past, the active tab steps forward instead of resetting the period.
  components.push(
    ...viewButtons(view, inPast),
    {
      type: 'button',
      label: { en: 'Previous', fr: 'Précédent' },
      icon: 'chevron-left',
      action: { key: 'nav' },
    },
  );

  return { ttl_seconds: 60, components };
}

export function resetProductionStateForTests() {
  productionView = 'day';
  periodOffset.clear();
}
