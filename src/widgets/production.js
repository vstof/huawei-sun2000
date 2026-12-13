// -----------------------------------------------------------------------------
// The production widget: one widget, three views (Day / Month / Year) chosen
// with a "View" picker button, because Gladys has no tabs inside a widget,
// only one focal chart per content and at most 4 buttons per card. Each view
// is a PERIOD, charted at the finer grain:
//
//   - Day:   the selected day, hour by hour (24 bars).
//   - Month: the selected month, day by day (one bar per observed day).
//   - Year:  the selected year, month by month (one bar per observed month).
//
// The period and its total share ONE big heading instead of a small value tile
// plus a chart title: same information, less vertical space in the card.
//
// Navigation is in-memory (back to the current period after a restart). The
// three controls are one "View: <period>" button (a form picks Day/Month/Year)
// and two dedicated buttons, Previous then Next, side by side. Choosing any
// view returns to that view's current period.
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

/**
 * The three controls: one view picker (a select form) and the two navigation
 * buttons, Previous immediately followed by Next. Three buttons fit the
 * four-button budget with room to spare; each action key is unique.
 */
function controlButtons() {
  return [
    {
      type: 'button',
      label: {
        en: `View: ${VIEW_TABS[productionView].en}`,
        fr: `Vue : ${VIEW_TABS[productionView].fr}`,
      },
      icon: 'layers',
      style: 'primary',
      action: {
        key: 'view_select',
        fields: [
          {
            key: 'view',
            type: 'select',
            label: { en: 'View', fr: 'Vue' },
            options: VIEWS.map((view) => ({ value: view, label: VIEW_TABS[view] })),
            display: 'dropdown',
            required: true,
            default: productionView,
          },
        ],
      },
    },
    {
      type: 'button',
      label: { en: 'Previous', fr: 'Précédent' },
      icon: 'chevron-left',
      action: { key: 'nav' },
    },
    {
      type: 'button',
      label: { en: 'Next', fr: 'Suivant' },
      icon: 'chevron-right',
      action: { key: 'nav_next' },
    },
  ];
}

export async function handleProductionAction(actionKey, values) {
  // The picker relays the chosen view in `values`; the legacy view_<view>
  // keys stay accepted for callers that already know the view.
  let requestedView = null;
  if (actionKey === 'view_select') {
    requestedView = values?.view;
    if (!VIEWS.includes(requestedView)) {
      return { en: 'Choose a view', fr: 'Choisissez une vue' };
    }
  } else if (actionKey.startsWith('view_')) {
    requestedView = actionKey.slice('view_'.length);
  }
  if (VIEWS.includes(requestedView)) {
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

  // One view picker, then Previous immediately followed by Next.
  components.push(...controlButtons());

  return { ttl_seconds: 60, components };
}

export function resetProductionStateForTests() {
  productionView = 'day';
  periodOffset.clear();
}
