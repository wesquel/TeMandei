/* @ds-bundle: {"format":4,"namespace":"Anil","components":[{"name":"Button"},{"name":"Input"},{"name":"Badge"},{"name":"Card"},{"name":"StatCard"},{"name":"DataTable"},{"name":"Tabs"},{"name":"Alert"},{"name":"NavItem"},{"name":"ProgressBar"},{"name":"Icon"}]} */
(function () {
  var React = window.React;
  var h = React.createElement;

  function cx() {
    var out = [];
    for (var i = 0; i < arguments.length; i++) if (arguments[i]) out.push(arguments[i]);
    return out.join(' ');
  }
  function omit(obj, keys) {
    var r = {};
    for (var k in obj) if (Object.prototype.hasOwnProperty.call(obj, k) && keys.indexOf(k) < 0) r[k] = obj[k];
    return r;
  }

  function Icon(p) {
    return h('span', Object.assign({ 'aria-hidden': p['aria-label'] ? undefined : true }, omit(p, ['name', 'size', 'fill', 'className', 'style']), {
      className: cx('an-icon', p.className),
      style: Object.assign({}, p.size ? { fontSize: p.size } : null, p.fill ? { fontVariationSettings: "'FILL' 1" } : null, p.style)
    }), p.name);
  }

  function Button(p) {
    var variant = p.variant || 'primary';
    var size = p.size || 'md';
    var iconOnly = p.icon && !p.children;
    var rest = omit(p, ['variant', 'size', 'icon', 'iconRight', 'className', 'children']);
    return h('button', Object.assign({ type: 'button' }, rest, {
      className: cx('an-btn', 'an-btn-' + variant, 'an-btn-' + size, iconOnly && 'an-btn-icononly', p.className)
    }), p.icon ? h(Icon, { name: p.icon }) : null, p.children, p.iconRight ? h(Icon, { name: p.iconRight }) : null);
  }

  var uid = 0;
  function Input(p) {
    var idRef = React.useRef(null);
    if (!idRef.current) idRef.current = p.id || 'an-input-' + (++uid);
    var id = idRef.current;
    var rest = omit(p, ['label', 'hint', 'error', 'icon', 'className', 'id']);
    return h('div', { className: cx('an-field', p.error && 'an-field-error', p.className) },
      p.label ? h('label', { className: 'an-field-label', htmlFor: id }, p.label) : null,
      h('div', { className: 'an-input-wrap' },
        p.icon ? h(Icon, { name: p.icon }) : null,
        h('input', Object.assign({ id: id, 'aria-invalid': p.error ? true : undefined }, rest, { className: 'an-input' }))),
      (p.error || p.hint) ? h('span', { className: 'an-field-hint' }, typeof p.error === 'string' ? p.error : p.hint) : null);
  }

  function Badge(p) {
    var tone = p.tone || 'neutral';
    return h('span', { className: cx('an-badge', 'an-badge-' + tone, p.className) },
      p.dot ? h('span', { className: 'an-badge-dot' }) : null, p.children);
  }

  function Card(p) {
    var rest = omit(p, ['title', 'subtitle', 'actions', 'flush', 'className', 'children']);
    var head = (p.title || p.actions) ? h('div', { className: 'an-card-head' },
      h('div', null,
        p.title ? h('h3', { className: 'an-card-title' }, p.title) : null,
        p.subtitle ? h('p', { className: 'an-card-sub' }, p.subtitle) : null),
      p.actions || null) : null;
    return h('section', Object.assign({}, rest, { className: cx('an-card', p.flush && 'an-card-flush', p.className) }), head, p.children);
  }

  function Sparkline(p) {
    var data = p.data || [];
    if (data.length < 2) return null;
    var w = p.width || 96, ht = p.height || 32, pad = 2;
    var min = Math.min.apply(null, data), max = Math.max.apply(null, data), span = (max - min) || 1;
    var pts = data.map(function (v, i) {
      return [pad + i * (w - pad * 2) / (data.length - 1), pad + (ht - pad * 2) * (1 - (v - min) / span)];
    });
    var line = pts.map(function (q, i) { return (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1); }).join(' ');
    var area = line + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + ht + ' L' + pts[0][0].toFixed(1) + ' ' + ht + ' Z';
    return h('svg', { className: 'an-spark', width: w, height: ht, viewBox: '0 0 ' + w + ' ' + ht, 'aria-hidden': true },
      h('path', { className: 'an-spark-area', d: area }),
      h('path', { className: 'an-spark-line', d: line, style: p.color ? { stroke: p.color } : null }));
  }

  function StatCard(p) {
    var trend = p.trend || (typeof p.delta === 'number' ? (p.delta >= 0 ? 'up' : 'down') : null);
    var deltaText = typeof p.delta === 'number' ? ((p.delta >= 0 ? '+' : '−') + Math.abs(p.delta).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%') : p.delta;
    return h('section', { className: cx('an-card', 'an-stat', p.className) },
      h('div', { className: 'an-stat-top' },
        h('span', { className: 'an-stat-label' }, p.label),
        p.icon ? h('span', { className: 'an-stat-icon' }, h(Icon, { name: p.icon, size: 18 })) : null),
      h('div', { className: 'an-stat-value' }, p.value),
      h('div', { className: 'an-stat-foot' },
        deltaText != null ? h('span', { className: cx('an-delta', 'an-delta-' + (p.tone === 'success' ? 'up' : p.tone === 'danger' ? 'down' : trend)) },
          h(Icon, { name: trend === 'down' ? 'trending_down' : 'trending_up' }), deltaText,
          p.caption ? h('span', { className: 'an-delta-cap' }, p.caption) : null) : h('span'),
        p.spark ? h(Sparkline, { data: p.spark, color: p.sparkColor }) : null));
  }

  function DataTable(p) {
    var cols = p.columns || [];
    var rows = p.rows || [];
    return h('div', { className: cx('an-table-wrap', p.className) },
      h('table', { className: 'an-table' },
        h('thead', null, h('tr', null, cols.map(function (c) {
          return h('th', { key: c.key, className: c.align === 'right' ? 'an-num' : null, scope: 'col' }, c.header);
        }))),
        h('tbody', null, rows.map(function (r, i) {
          return h('tr', { key: r.id != null ? r.id : i }, cols.map(function (c) {
            var v = c.render ? c.render(r) : r[c.key];
            return h('td', { key: c.key, className: cx(c.align === 'right' && 'an-num', c.mono && 'an-mono') }, v);
          }));
        }))));
  }

  function Tabs(p) {
    var items = p.items || [];
    var st = React.useState(p.defaultValue != null ? p.defaultValue : (items[0] && items[0].value));
    var value = p.value != null ? p.value : st[0];
    function pick(v) { if (p.value == null) st[1](v); if (p.onChange) p.onChange(v); }
    return h('div', { className: cx('an-tabs', p.className), role: 'tablist', 'aria-label': p['aria-label'] },
      items.map(function (it) {
        return h('button', { key: it.value, type: 'button', role: 'tab', className: 'an-tab', 'aria-selected': it.value === value ? 'true' : 'false', onClick: function () { pick(it.value); } }, it.label);
      }));
  }

  var ALERT_ICON = { info: 'info', success: 'check_circle', warning: 'warning', danger: 'error' };
  function Alert(p) {
    var tone = p.tone || 'info';
    return h('div', { className: cx('an-alert', 'an-alert-' + tone, p.className), role: tone === 'danger' ? 'alert' : 'status' },
      h(Icon, { name: ALERT_ICON[tone] || 'info' }),
      h('div', null,
        p.title ? h('div', { className: 'an-alert-title' }, p.title) : null,
        p.children ? h('div', { className: 'an-alert-body' }, p.children) : null));
  }

  function NavItem(p) {
    var rest = omit(p, ['icon', 'active', 'count', 'className', 'children']);
    return h('a', Object.assign({ href: '#' }, rest, { className: cx('an-nav', p.className), 'aria-current': p.active ? 'page' : undefined }),
      p.icon ? h(Icon, { name: p.icon, fill: p.active }) : null,
      h('span', null, p.children),
      p.count != null ? h('span', { className: 'an-nav-count' }, p.count) : null);
  }

  function ProgressBar(p) {
    var max = p.max || 100;
    var pct = Math.max(0, Math.min(100, (p.value / max) * 100));
    return h('div', { className: cx('an-progress', p.tone && 'an-progress-' + p.tone, p.className) },
      (p.label || p.showValue !== false) ? h('div', { className: 'an-progress-head' },
        h('span', { className: 'an-progress-label' }, p.label),
        p.showValue !== false ? h('span', { className: 'an-progress-value' }, p.valueText || Math.round(pct) + '%') : null) : null,
      h('div', { className: 'an-progress-track', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': p.value, 'aria-label': p.label },
        h('div', { className: 'an-progress-fill', style: { width: pct + '%' } })));
  }

  window.Anil = Object.assign(window.Anil || {}, {
    Button: Button, Input: Input, Badge: Badge, Card: Card, StatCard: StatCard, Sparkline: Sparkline,
    DataTable: DataTable, Tabs: Tabs, Alert: Alert, NavItem: NavItem, ProgressBar: ProgressBar, Icon: Icon
  });
})();
