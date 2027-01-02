// SPDX-License-Identifier: GPL-3.0-or-later
// The panel beside the drawing: what is selected, and its settings.
import { shareConnector } from './shareplug.js';
import { shopLinks } from './suppliers.js';
import { plan, showPlan } from './twist.js';
import { AMPS, ampsText, componentText, pinHint, pinJobs, readAmps, SIZES } from './components.js';
import { deep, simpleSwitch } from './start.js';
import { byPins, connectorChoices, functionChoices, nameAll, shortName } from './names.js';
import { editFace, faceSection, wireFaces } from './faceview.js';
import { el, icon, dot, wireBar, COLORS, paint, colorName, suggest, lengthText, fractionText } from './kit.js';

const FREE_ENDS = { flyingLead: 'Flying lead', eyelet: 'Eyelet', ringTerminal: 'Ring terminal', bare: 'Bare end', cut: 'Cut in a wire' };
const SYMBOLS = { none: 'None', ground: 'Ground', chassisGround: 'Chassis ground', power: 'Power' };
const GAUGES = [24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 4, 2].map((v) => [`awg ${v}`, `${v} AWG`]);
const METRIC = [0.35, 0.5, 0.75, 1, 1.5, 2.5, 4, 6, 10, 16].map((v) => [`mm2 ${v}`, `${v} mm²`]);

// `act`: { press(name), classic(), editPins(id) }
export function startInspector(box, engine, act) {
  let data = null;
  let key = '';

  // ---- fields ----
  const ids = () => (data.items || []).map((i) => i.id).filter(Boolean);
  const get = (item, path) => path.split('.').reduce((o, k) => o?.[k], item);
  // [value, all the same?]
  const shared = (path) => {
    const values = data.items.map((i) => JSON.stringify(get(i, path) ?? null));
    return [JSON.parse(values[0]), values.every((v) => v === values[0])];
  };
  const send = async (more) => {
    if (!(await engine.change({ op: 'set', kind: data.kind, ids: ids(), ...more }))) draw(true);
  };
  const set = (path, value) => send({ set: { [path]: value } });
  const setLength = (path, text) => send({ lengths: { [path]: text } });

  const row = (label, control, note) => el('label.field', {}, el('span', {}, label), control, note ? el('small', {}, note) : null);
  function input(path, { length, decimals, number, suffix, placeholder = '', fraction, area, disabled, options } = {}) {
    const [value, same] = shared(path);
    const text = !same ? '' : length ? (value ? (fraction ? fractionText : lengthText)(value, data.units, decimals) : '') : String(value ?? '');
    const node = el(area ? 'textarea' : 'input', { 'data-key': path, placeholder: same ? placeholder : 'Several values', disabled, rows: area ? 2 : null, inputmode: number ? 'decimal' : null });
    node.value = text;
    let before = text;
    const commit = () => {
      if (node.value === before) return;
      before = node.value;
      if (length) return setLength(path, node.value);
      if (!number) return set(path, node.value);
      const typed = Number(node.value.replace(',', '.'));
      Number.isFinite(typed) && typed >= 0 ? set(path, typed) : draw(true);
    };
    node.onchange = commit;
    node.onkeydown = (event) => {
      if (event.key === 'Enter' && !area) node.blur();
      if (event.key === 'Escape') {
        node.value = before;
        node.blur();
        event.stopPropagation();
      }
    };
    node.isBusy = () => node.value !== before;
    if (options) suggest(node, options, commit);
    const unit = length ? data.units : suffix;
    return unit ? el('span.unit', {}, node, el('span', {}, unit)) : node;
  }
  function select(path, choices, { empty, disabled, write = (v) => set(path, v) } = {}) {
    const [value, same] = shared(path);
    const node = el('select', { 'data-key': path, disabled });
    if (!same) node.append(el('option', { value: '\u0000', selected: true, disabled: true }, 'Several values'));
    const list = Array.isArray(choices) ? choices : Object.entries(choices);
    const now = value ?? empty ?? '';
    if (same && !list.some(([v]) => v === now)) node.append(el('option', { value: now, selected: true }, now || 'None'));
    for (const [v, text] of list) node.append(el('option', { value: v, selected: same && v === now }, text));
    node.onchange = () => write(node.value);
    return node;
  }
  function toggle(path, text, hint) {
    const [value, same] = shared(path);
    const node = el('input', { type: 'checkbox', role: 'switch', 'data-key': path });
    node.checked = same && Boolean(value);
    node.indeterminate = !same;
    node.onchange = () => set(path, node.checked);
    return el('label.switch', {}, el('span', {}, text, hint ? el('small', {}, hint) : null), node);
  }
  const section = (title, ...rows) => el('section', {}, title ? el('h3', {}, title) : null, rows);
  const fold = (title, ...rows) => {
    const box2 = el('details.fold', { 'data-fold': title }, el('summary', {}, title, icon('go')), rows);
    box2.open = folds.has(title);
    box2.ontoggle = () => (box2.open ? folds.add(title) : folds.delete(title));
    return box2;
  };
  const folds = new Set();
  const head = (kind, title, sub, ...extra) => el('header', {}, el('div.what', {}, icon(kind), el('div', {}, el('h2', {}, title), sub ? el('p', {}, sub) : null),
    kind === 'harness' ? null : el('button.quiet', { type: 'button', title: 'Delete', 'aria-label': 'Delete', onclick: () => act.press('Delete') }, icon('bin'))), extra);
  const more = (text) => el('button.more', { type: 'button', onclick: act.classic }, text, icon('go'));
  const jump = (end) => el('button.jump', { type: 'button', onclick: () => engine.change({ op: 'select', kind: end.kind, id: end.id }) }, icon(end.kind), el('span', {}, end.text), icon('go'));

  // Base and stripe, picked by looking.
  function colors(disabled) {
    const [base, sameBase] = shared('baseColor');
    const [stripe, sameStripe] = shared('stripeColor');
    const pick = (path, now, none) => {
      const custom = el('input', { type: 'color', 'aria-label': 'Another color', value: /^#/.test(now) ? now : '#888888', disabled });
      custom.onchange = () => set(path, custom.value);
      return el('div.swatches', { role: 'group', 'aria-label': path === 'baseColor' ? 'Color' : 'Stripe' },
        none ? el('button.none', { type: 'button', title: 'No stripe', 'aria-label': 'No stripe', 'aria-pressed': !now, disabled, onclick: () => set(path, '') }) : null,
        Object.entries(COLORS).map(([code, [name, css]]) => {
          const b = el('button', { type: 'button', title: name, 'aria-label': name, 'aria-pressed': now === code, disabled, onclick: () => set(path, code) });
          b.style.setProperty('--c', css);
          return b;
        }), el('span.custom', { title: 'Another color', 'aria-pressed': /^#/.test(now) }, custom));
    };
    return section(null,
      el('div.label', {}, el('span', {}, 'Color'), el('span', {}, sameBase ? colorName(base) || 'None' : 'Several')), pick('baseColor', sameBase ? base : '', false),
      el('div.label', {}, el('span', {}, 'Stripe'), el('span', {}, sameStripe ? colorName(stripe) || 'None' : 'Several')), pick('stripeColor', sameStripe ? stripe : '\u0000', true));
  }

  const labels = () => (engine.schematic()?.connectors || []).map((x) => x.label);
  // What wires are for. It is written on their pins too.
  function functionBox(items) {
    const same = items.every((w) => w.name === items[0].name);
    const node = el('input', { 'data-key': 'function', placeholder: same ? 'Injector 1, TPS, IAC, Ground' : 'Several' });
    node.value = same ? items[0].name || '' : '';
    let before = node.value;
    const commit = async () => {
      const text = node.value.trim();
      if (text === before.trim()) return;
      before = node.value;
      // In the order of their pins, not the order they were picked in.
      const sorted = byPins(items, engine.schematic()?.connectors || []);
      const names = nameAll(text, sorted.length);
      if (!(await engine.change({ op: 'nameWires', wires: sorted.map((w, i) => ({ id: w.id, name: names[i] })) }))) draw(true);
    };
    node.onchange = commit;
    node.onkeydown = (event) => {
      if (event.key === 'Enter') node.blur();
      if (event.key === 'Escape') {
        node.value = before;
        node.blur();
        event.stopPropagation();
      }
    };
    node.isBusy = () => node.value !== before;
    suggest(node, () => functionChoices(engine.choices({ what: 'functions' }).map((c) => c.value), before), commit);
    return node;
  }

  // ---- one view for each kind of item ----
  const views = {
    harness([h]) {
      const c = data.counts;
      const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
      return [head('harness', h.name || 'Untitled harness', [count(c.connectors, 'connector', 'connectors'), count(c.wires, 'wire', 'wires'), count(c.splices, 'splice', 'splices')].join(', ')),
        section(null, row('Name', input('name')), row('Part number', input('partNumber')), row('Revision', input('revision')),
          row('Units', select('units', [['in', 'Inches'], ['mm', 'Millimeters'], ['cm', 'Centimeters']])), row('Notes', input('description', { area: true }))),
        section('Wire length', row('Service loop', input('settings.serviceLoopPercent', { number: true, suffix: '%' })),
          row('Round up to', input('settings.lengthRoundingIncrementMm', { length: true, fraction: true, placeholder: 'No rounding' }))),
        deep(fold('Extra length at each end', [['pin', 'Pin or terminal'], ['splice', 'Splice'], ['flyingLead', 'Flying lead'], ['eyelet', 'Eyelet'], ['ringTerminal', 'Ring terminal'], ['bare', 'Bare end']]
          .map(([k, text]) => row(text, input(`settings.stripAllowanceMm.${k}`, { length: true, placeholder: '0' })))), Object.values(h.settings?.stripAllowanceMm || {}).some(Boolean)),
        deep(fold('Waste and bundles', row('Wire waste', input('settings.wasteFactorWirePercent', { number: true, suffix: '%' })), row('Sleeving waste', input('settings.wasteFactorSleevingPercent', { number: true, suffix: '%' })),
          row('Twist take-up', input('settings.twistTakeUpPercent', { number: true, suffix: '%' })), row('Sleeving margin', input('settings.sleevingDiameterMarginPercent', { number: true, suffix: '%' })),
          row('Packing factor', input('settings.packingFactor', { number: true })))),
        deep(fold('Electrical', row('System voltage', input('settings.systemVolts', { number: true, suffix: 'V', placeholder: '12' }), 'For wire sizes')), h.settings?.systemVolts),
        deep(fold('Title block', row('Author', input('author')), row('Copyright', input('copyrightOwner', { placeholder: 'None set' }))))];
    },
    wire(items) {
      const s = data.summary;
      const [first] = items;
      const one = items.length === 1;
      const supplied = items.some((w) => w.premade);
      const sameLook = shared('baseColor')[1] && shared('stripeColor')[1];
      const [gauge, sameGauge] = shared('gauge');
      const gaugeKey = `${gauge.system} ${gauge.value}`;
      const unknown = sameGauge && gaugeKey === 'mm2 0'; // a harness drawn from a pin table
      const known = [...GAUGES, ...METRIC];
      const size = el('select', { 'data-key': 'gauge', disabled: supplied }, sameGauge ? null : el('option', { selected: true, disabled: true }, 'Several values'),
        unknown ? el('option', { value: gaugeKey, selected: true }, 'Not known') : null,
        known.some(([v]) => v === gaugeKey) || !sameGauge || unknown ? null : el('option', { value: gaugeKey, selected: true }, gauge.system === 'awg' ? `${gauge.value} AWG` : `${gauge.value} mm²`),
        [['AWG', GAUGES], ['Metric', METRIC]].map(([label, list]) => el('optgroup', { label }, list.map(([v, text]) => el('option', { value: v, selected: sameGauge && v === gaugeKey }, text)))));
      size.onchange = () => {
        const [system, value] = size.value.split(' ');
        set('gauge', { system, value: Number(value) });
      };
      return [head('wire', one ? first.name || 'What is this wire for?' : `${items.length} wires`, one ? first.circuitId : null,
        sameLook ? el('div.hero-wire', {}, wireBar(first.baseColor, first.stripeColor)) : el('div.hero-wire.many', {}, items.slice(0, 7).map((w) => wireBar(w.baseColor, w.stripeColor))),
        el('div.result', {}, el('strong', { class: s.lengthKnown ? null : 'open' }, s.length.replace(' (override)', '')), one && first.lengthOverrideMm !== undefined ? el('span.soft', {}, ' set by hand') : null, s.lengthDetail ? el('details', {}, el('summary', {}, one && s.lengthKnown ? 'How it adds up' : 'Why'), el('p', {}, s.lengthDetail)) : null)),
        one ? section('Runs between', jump(s.endA), jump(s.endB)) : null,
        one ? wireFaces([s.endA, s.endB], () => draw(true)) : null,
        section(null, row('Function', functionBox(items), one ? null : 'A name with a number counts up, such as Injector 1 to 8'), one ? deep(row('Circuit ID', input('circuitId'))) : null, row('Size', size),
          row('Type', select('wireTypeId', [['', 'None'], ...s.wireTypes.map((t) => [t.value, t.text])], { disabled: supplied }), one && s.diameter ? `${s.diameter} across${s.diameterNote ? `, ${s.diameterNote}` : ''}` : null)),
        one ? section('Current', row('Carries', input('loadAmps', { number: true, suffix: 'A', placeholder: s.size ? `${Number(s.size.amps.toFixed(1))}` : 'Not known' }), s.size && !s.size.typed ? `For ${s.size.from.join(', ')}` : s.size ? null : 'Or pick the pump, fan or light and enter what it draws'),
          s.size ? [s.size.facts.map((f) => el(f.ok ? 'p.fit.good' : 'p.fit.poor', {}, icon(f.ok ? 'check' : 'warn'), f.text)), sizeLine(s.size), supplied || !s.size.use || (s.size.ok && known.length) || s.size.use.same ? null : el('div.picks', {}, el('button.small', { type: 'button', onclick: () => set('gauge', { system: s.size.use.system, value: s.size.use.value }) }, `Use ${s.size.use.text}`)), sizeBasis()] : null) : null,
        data.cables.length ? section(data.cables.length === 1 ? 'Part of a cable' : 'Part of cables', data.cables.map(jump)) : one || supplied ? null : group(items),
        colors(supplied),
        one && s.fuse ? section('Behind a fuse', row('Fuse', el('button.jump', { type: 'button', onclick: () => engine.change({ op: 'select', kind: 'connector', id: s.fuse.id }) }, el('span', {}, [s.fuse.label, ampsText(s.fuse.amps)].filter(Boolean).join(', ')), icon('go'))),
          row('Wire limit', input('maxAmps', { number: true, suffix: 'A', placeholder: 'Not set' }), 'The most this wire may carry, by its maker, where it runs: heat and a tight bundle lower it'),
          first.maxAmps > 0 && s.fuse.amps > 0 ? el(first.maxAmps >= s.fuse.amps ? 'p.fit.good' : 'p.fit.poor', {}, icon(first.maxAmps >= s.fuse.amps ? 'check' : 'warn'), first.maxAmps >= s.fuse.amps ? 'The fuse blows first' : 'The wire could burn before the fuse blows') : null) : null,
        section('Length', row('Set by hand', input('lengthOverrideMm', { length: true, placeholder: 'From the layout', disabled: supplied })),
          s.trimmable ? row('Trim to', input('trimToMm', { length: true, placeholder: 'What the route needs' })) : null),
        deep(section(null, toggle('factory', 'Factory wire', 'Already in the vehicle: not cut or counted')), items.some((w) => w.factory)),
        supplied ? more(`Comes with ${first.premade?.partNumber || 'a pre-made part'}: options`) : null];
    },
    connector([c]) {
      if (c.component) return component(c);
      const wired = c.pins.filter((p) => p.wires.length).length;
      const lines = c.pins.slice(0, 60);
      const pinCount = el('input', { type: 'number', min: 1, max: 999, value: c.pins.length, 'data-key': 'pinCount' });
      pinCount.onchange = async () => {
        if (!(await engine.change({ op: 'pinCount', id: c.id, count: Number(pinCount.value) }))) draw(true);
      };
      return [head('connector', c.label || 'Unnamed connector', [c.block?.name && !(c.label || '').startsWith(c.block.name) ? `Plug of ${c.block.name}` : '', c.factoryCode, c.partNumber, `${wired} of ${c.pins.length} pins wired`].filter(Boolean).join(', ')),
        section(null, row('Name', input('label', { placeholder: 'DDE plug 1, ABS, Steering servo', options: () => connectorChoices(labels(), c.label) })), row('Factory code', input('factoryCode', { placeholder: 'X20008' }), c.factoryCode ? null : 'What the car maker\'s diagrams call it'), row('Housing', input('partNumber', { placeholder: 'Part number', options: () => engine.choices({ what: 'housings' }) }), c.partNumber && !c.inLibrary ? 'Not in the parts library, so parts are not checked' : null), shopLinks(c.partNumber)),
        faceSection(c, { redraw: () => draw(true), edit: (item, face) => editFace(engine, item, face), pick: (pin) => {
          const p = c.pins.find((x) => x.id === pin.id);
          p.wires.length ? engine.change({ op: 'select', kind: 'wire', id: p.wires[0].id }) : act.editPins(c.id);
        } }),
        c.pins.length > 12 && !c.drawsAmps ? deep(draws(c)) : draws(c),
        firmware(c),
        el('section.pinlist', {}, el('div.label', {}, el('h3', {}, 'Pins'), el('button.small', { type: 'button', onclick: () => act.editPins(c.id) }, icon('grow'), 'Edit pins')),
          el('ol', {}, lines.map((p) => {
            const trouble = Object.values(p.warnings).join(' ');
            return el('li', { class: p.wires.length ? null : 'spare' }, el('button', { type: 'button', title: trouble || p.wired || null, onclick: () => (p.wires.length ? engine.change({ op: 'select', kind: 'wire', id: p.wires[0].id }) : act.editPins(c.id)) },
              el('b', {}, p.label), p.wires.length ? p.wires.slice(0, 3).map((w) => dot(w.base, w.stripe)) : el('span.dot.empty'),
              el('span', {}, p.circuitText || (p.isCavityPlug ? 'Plugged' : p.wires.length ? p.wired : 'Open')), trouble ? el('i.trouble', {}, icon('warn')) : null));
          })), c.pins.length > lines.length ? el('button.more', { type: 'button', onclick: () => act.editPins(c.id) }, `All ${c.pins.length} pins`, icon('go')) : null),
        fold('Part details', row('Maker', input('manufacturer')), row('Description', input('description')), row('Gender', select('gender', { none: 'Not set', male: 'Male', female: 'Female' })), row('Pin count', pinCount),
          row('Boot', input('bootPartNumber', { options: () => engine.choices({ what: 'boots', id: c.id }) })), row('Backshell', input('backshellPartNumber')), row('Strain relief', input('strainReliefPartNumber'))),
        deep(fold('On the schematic', row('Pin leads', select('schematicPinSide', { both: 'Both sides', left: 'Left side', right: 'Right side' }, { empty: 'both' })), toggle('schematicReverseRows', 'Last pin at the top')), c.schematicReverseRows),
        section(null, row('Notes', input('notes', { area: true })), deep(toggle('factory', 'Factory connector', 'Already in the vehicle: not built or counted'), c.factory)),
        deep(more('Pin label patterns and pins per sheet')),
        el('button.more', { type: 'button', onclick: () => shareConnector(c) }, 'Share it as a factory connector')];
    },
    splice([s]) {
      const covering = s.covering || { kind: 'none' };
      const kinds = { none: 'None', heatShrink: 'Heat shrink', tape: 'Tape', other: 'Other' };
      const shrink = covering.kind === 'heatShrink' ? groups(engine.choices({ what: 'sleeving', shrink: true })) : [];
      const part = el('select', { 'data-key': 'covering.sleevingId' }, el('option', { value: '' }, 'Pick the best fit'), shrink);
      part.value = covering.sleevingId || '';
      part.onchange = () => set('covering.sleevingId', part.value);
      return [head('splice', s.label || 'Unnamed splice', data.points.length === 1 ? '1 connection' : `${data.points.length} connections`),
        points(),
        section(null, row('Name', input('label')), row('Part number', input('partNumber')), row('Symbol', select('symbol', SYMBOLS, { empty: 'none' }))),
        section('Covering', row('Kind', select('covering.kind', kinds, { empty: 'none', write: (v) => set('covering', v === 'none' ? null : { ...covering, kind: v, lengthMm: covering.lengthMm || 25.4 }) })),
          covering.kind === 'heatShrink' ? row('Part', part, data.coveringNote) : null,
          ['tape', 'other'].includes(covering.kind) ? row('Material', input('covering.text')) : null,
          covering.kind !== 'none' ? row('Length', input('covering.lengthMm', { length: true })) : null),
        deep(fold('Size of the splice', row('Across', input('bodyDiameterMm', { length: true, decimals: data.units === 'in' ? 3 : 1, placeholder: 'Not set' })), row('Long', input('bodyLengthMm', { length: true, decimals: data.units === 'in' ? 3 : 1, placeholder: 'Not set' }))), s.bodyDiameterMm || s.bodyLengthMm),
        deep(more('Edit connection points'))];
    },
    freeEnd([f]) {
      return [head('freeEnd', f.label || FREE_ENDS[f.kind], f.label ? FREE_ENDS[f.kind] : null), points(),
        section(null, row('Kind', select('kind', FREE_ENDS)), row('Name', input('label')), row('Terminal', input('terminalPartNumber', { placeholder: 'Part number' }), f.warnings.join(' ')), row('Symbol', select('symbol', SYMBOLS, { empty: 'none' }))),
        more('Edit connection points')];
    },
    cable([c]) {
      const bought = c.source === 'bought';
      return [head('cable', c.label || 'Unnamed cable', [`${data.wires.length} wires`, data.length].filter(Boolean).join(', '), el('div.hero-wire.many', {}, data.wires.slice(0, 7).map((w) => wireBar(w.base, w.stripe)))),
        section(null, row('Name', input('label')), row('Source', select('source', { built: 'Built here', bought: 'Bought ready-made' })), bought ? row('Part number', input('partNumber')) : null,
          bought ? row('Jacket across', input('jacketOdMm', { length: true, placeholder: 'Not set' })) : null, toggle('twisted', 'Twisted'), c.twisted ? row('One twist', input('layLengthMm', { length: true, placeholder: 'Not set' })) : null,
          c.shieldWireId && !bought ? row('Shield part', input('shieldPartNumber')) : null),
        data.can ? section('Bus end resistors', el('p.explain', {}, 'A CAN bus needs one 120 ohm resistor at each of its two ends, often inside a module.'),
          row('Where', select('canEnds', { '': 'Not decided', modules: 'Inside the modules', harness: 'Added in this harness' }, { empty: '' }), c.canEnds === 'harness' ? 'Add the resistors under Build > Other items to order them' : null)) : null,
        bought ? null : section('Shield', c.shieldWireId ? [jump({ kind: 'wire', id: c.shieldWireId, text: 'Shield wire' }), el('p.explain', {}, 'Its ends start bare. On the schematic, drag one to where the shield grounds and leave the other cut back.')] : el('p.explain', {}, 'Braid or foil around the wires, with a drain wire of its own.'),
          el('button.small', { type: 'button', onclick: () => engine.change({ op: 'shield', id: c.id }) }, c.shieldWireId ? 'Remove the shield' : 'Add a shield')),
        section('Wires', wireList(data.wires)), section(null, row('Notes', input('notes', { area: true }))), el('button.more', { type: 'button', onclick: () => engine.change({ op: 'ungroup', id: c.id }) }, 'Take the cable apart and keep the wires')];
    },
    segment(items) {
      const s = data.summary;
      const one = items.length === 1;
      const sleeving = el('select', { 'data-key': 'sleevingId' }, s.sameSleeving ? null : el('option', { value: '\u0000', disabled: true }, 'Several kinds'), el('option', { value: '' }, 'None'), groups(engine.choices({ what: 'sleeving' })));
      sleeving.value = s.sameSleeving ? s.sleevingId : '\u0000';
      sleeving.onchange = () => set('sleevingId', sleeving.value);
      return [head('segment', one ? items[0].label || 'Branch' : `${items.length} branches`, one ? `${s.from} to ${s.to}` : `${s.total} in all`,
        one && s.wires.length ? el('div.bundle', {}, bundle(s.wires), el('p', {}, el('strong', {}, s.bundle), ` across, ${s.wires.length === 1 ? '1 wire' : `${s.wires.length} wires`}`, s.estimated ? el('small', {}, `${s.estimated} sized from gauge`) : null)) : null),
        one ? section(null, row('Length', input('lengthMm', { length: true, placeholder: 'Measure and enter' })), row('Name', input('label', { placeholder: 'Such as Trunk' }))) : null,
        section('Sleeving', sleeving, s.fit ? el(s.fitOk ? 'p.fit.good' : 'p.fit.poor', {}, icon(s.fitOk ? 'check' : 'warn'), s.fit) : null,
          s.suggestions.length ? el('div.picks', {}, el('small', {}, 'Sizes that fit'), s.suggestions.filter((x) => x.value !== s.sleevingId).slice(0, 5).map((x) => el('button.small', { type: 'button', onclick: () => set('sleevingId', x.value) }, x.text))) : null,
          s.factoryOnly && s.sleevingId ? toggle('addOnSleeving', 'Added in this build', 'Only factory wires run here, so it is not counted otherwise') : null),
        one && s.wires.length > 3 ? deep(section('Concentric twist', twistNote(s.wires))) : null,
        one && s.wires.length ? section('Wires inside', wireList(s.wires)) : null,
        one ? deep(more(s.layers ? `Extra layers of sleeving (${s.layers})` : 'Add another layer of sleeving'), s.layers) : null];
    },
    node([n]) {
      const ref = el('select', { 'data-key': 'ref' }, el('option', { value: '' }, 'Branch point'), data.refs.map((r) => el('option', { value: r.value }, r.text)));
      ref.value = n.refId;
      const kind = { connector: 'connector', splice: 'splice' }[n.type] || (n.refId ? 'freeEnd' : '');
      ref.onchange = () => engine.change({ op: 'nodeRef', id: n.id, ref: ref.value });
      return [head('node', data.refs.find((r) => r.value === n.refId)?.text || 'Branch point', data.segments === 1 ? '1 branch meets here' : `${data.segments} branches meet here`), section(null, row('What is here', ref)), kind ? section(null, jump({ kind, id: n.refId, text: `All about ${data.refs.find((r) => r.value === n.refId)?.text}` })) : null];
    },
    accessory([a]) {
      const label = a.kind === 'label';
      const cover = el('select', { 'data-key': 'coverSleevingId' }, el('option', { value: '' }, 'None'), groups(engine.choices({ what: 'sleeving' })));
      cover.value = a.coverSleevingId;
      cover.onchange = () => set('coverSleevingId', cover.value);
      return [head('accessory', label ? a.text || 'Label' : 'Tie', label ? 'Label' : null),
        section(null, row('Kind', select('kind', { label: 'Label', tie: 'Tie' })), label ? row('Text', input('text')) : null, row('Part number', input('partNumber')),
          row('Distance', input('offsetMm', { length: true, placeholder: '0', disabled: !data.length }), data.length ? `From ${data.from}, on a branch ${data.length} long` : 'Give the branch a length first'),
          label ? row('Cover', cover) : null, label && a.coverSleevingId ? row('Cover length', input('coverLengthMm', { length: true })) : null, row('Notes', input('notes', { area: true })))];
    },
    note([n]) {
      return [head('note', 'Note', n.layout ? 'On the layout' : 'On the schematic'),
        section(null, row('Text', input('text', { area: true })), toggle('flag', 'Show as a number', 'With its text listed on the printed sheet'))];
    },
    mixed: () => (data.device ? views.device(data.device) : [head('mixed', `${data.count} items`, 'Select one kind of item to change several at once')]),
    // All the plugs of one module.
    device: ({ name, plugs }) => [head('connector', name || 'Module', `${plugs.length} plugs, ${plugs.reduce((n, p) => n + p.wired, 0)} of ${plugs.reduce((n, p) => n + p.pins, 0)} pins wired`),
      section('Plugs', el('ul.wires', {}, plugs.map((p) => el('li', {}, el('button', { type: 'button', onclick: () => engine.change({ op: 'select', kind: 'connector', id: p.id }) }, icon('connector'),
        el('span', {}, shortName(p.label, name), el('small', {}, `${p.wired} of ${p.pins} pins wired`)))))),
      el('p.explain', {}, 'One module. Draw wires from the pins of any of its plugs. In the layout, each plug is the end of its own branch.'))],
  };
  const groups = (list) => Object.entries(Object.groupBy ? Object.groupBy(list, (s) => s.family) : list.reduce((all, s) => ((all[s.family] ||= []).push(s), all), {}))
    .map(([family, sizes]) => el('optgroup', { label: family }, sizes.map((s) => el('option', { value: s.value }, `${family} ${s.text}`))));
  const wireList = (wires) => el('ul.wires', {}, wires.map((w) => el('li', {}, el('button', { type: 'button', onclick: () => engine.change({ op: 'select', kind: 'wire', id: w.id }) }, dot(w.base, w.stripe), el('span', {}, w.text)))));
  const points = () => (data.points.length ? section('Joins', el('ul.wires', {}, data.points.map((p) => el('li', {}, el('button', { type: 'button', disabled: !p.wire, onclick: () => engine.change({ op: 'select', kind: 'wire', id: p.wire.id }) },
    p.wire ? dot(p.wire.base, p.wire.stripe) : el('span.dot.empty'), el('span', {}, p.wired || 'Open', p.circuit ? el('small', {}, p.circuit) : null)))))) : null);

  // What size a wire should be, in a sentence.
  const sizeLine = (size) => {
    if (!size.use) return el('p.fit.poor', {}, icon('warn'), 'No size up to 1/0 is enough. Split the load over more wires.');
    if (!size.ok) return el('p.advice', {}, 'Use ', el('b', {}, size.use.text), ' or thicker.', size.lengthKnown ? null : ' Its length is not known yet, so this looks at heat only.');
    return el('p.explain', {}, size.use.same ? 'The thinnest that will do.' : `${size.use.text} would be enough.`, size.lengthKnown ? null : ' Its length is not known yet, so this looks at heat only.');
  };
  // Where the numbers come from, and what they take for granted.
  const PLACES = [['engine', 'Engine bay'], ['cabin', 'Cabin or trunk']];
  const BUNDLES = [['1', 'None or one'], ['3', '2 others'], ['4', '3 to 5 others'], ['7', '6 to 23 others'], ['25', '24 or more']];
  const INSULATION = [['80', '80 \u00b0C (GPT)'], ['105', '105 \u00b0C'], ['125', '125 \u00b0C (GXL, TXL, SXL)']];
  function sizeBasis() {
    const now = data.basis || {};
    const pick = (key, choices, standard) => {
      const node = el('select', { onchange: () => engine.change({ op: 'set', kind: 'harness', set: { [`settings.${key}`]: node.value } }) }, choices.map(([v, text]) => el('option', { value: v, selected: v === String(now[key] || standard) }, text)));
      return node;
    };
    return fold('How this is worked out', row('Where', pick('wirePlace', PLACES, 'engine')), row('Loaded wires beside it', pick('wireBundle', BUNDLES, '4')), row('Insulation', pick('insulationC', INSULATION, '80')),
      el('p.explain', {}, 'These three are for the whole harness. Heat: the US rule for boat wiring, 33 CFR 183.425, which allows for a hot engine space and for wires in a bundle. Voltage: at most 3% lost there and back, for copper at room temperature. A guide, not a guarantee: the maker of your wire has the last word, and a motor draws more as it starts.'));
  }
  // What the part behind a plug draws, and what that asks of its wires.
  function draws(c) {
    const feeds = c.feeds || [];
    const thin = feeds.filter((w) => !w.size.ok && w.size.use);
    return section('Current', row('Draws', input('drawsAmps', { number: true, suffix: 'A', placeholder: 'For a pump, fan or light' }), c.drawsAmps ? null : 'Then its wires get a size that suits them'),
      c.drawTrouble ? el('p.fit.poor', {}, icon('warn'), c.drawTrouble) : null,
      feeds.length ? el('ul.wires', {}, feeds.map((w) => el('li', {}, el('button', { type: 'button', onclick: () => engine.change({ op: 'select', kind: 'wire', id: w.id }) }, dot(w.base, w.stripe),
        el('span', {}, w.text, el('small', {}, [`${ampsText(Number(w.size.amps.toFixed(1)))}, ${w.now || 'no size yet'}`, w.size.ok ? '' : w.size.use ? `use ${w.size.use.text}` : 'too much for one wire'].filter(Boolean).join(': '))), w.size.ok ? icon('check') : el('i.trouble', {}, icon('warn')))))) : null,
      thin.length ? el('div.picks', {}, el('button.small', { type: 'button', onclick: () => engine.change({ op: 'sizeWires', ids: thin.map((w) => w.id) }) }, thin.length === 1 ? `Set it to ${thin[0].size.use.text}` : `Set these ${thin.length} sizes`)) : feeds.length ? el('p.fit.good', {}, icon('check'), 'Its wires are thick enough') : null,
      feeds.some((w) => !w.size.lengthKnown) ? el('p.explain', {}, 'Some lengths are not known yet, so this looks at heat only. Lay it out, or set lengths by hand, to count the voltage too.') : null, feeds.length ? sizeBasis() : null);
  }

  // A relay or fuse, with its socket or holder.
  function component(c) {
    const part = c.component;
    const fuse = part.type === 'fuse';
    const jobs = pinJobs(c);
    const put = async (values, more = {}) => {
      if (!(await engine.change({ op: 'component', id: c.id, set: values, ...more }))) draw(true);
    };
    const field = (key, { placeholder = '', options, read = (v) => v.trim(), suffix, value = part[key] || '' } = {}) => {
      const node = el('input', { 'data-key': key, placeholder, inputmode: suffix ? 'decimal' : null });
      node.value = value;
      let before = node.value;
      const commit = () => {
        if (node.value === before) return;
        const now = read(node.value);
        if (now === null) return draw(true);
        before = node.value;
        put({ [key]: now });
      };
      node.onchange = commit;
      node.onkeydown = (event) => event.key === 'Enter' && node.blur();
      node.isBusy = () => node.value !== before;
      if (options) suggest(node, options, commit);
      return suffix ? el('span.unit', {}, node, el('span', {}, suffix)) : node;
    };
    const amps = field('amps', { suffix: 'A', placeholder: fuse ? 'Such as 15' : 'If you know it', options: () => AMPS.map((v) => ({ value: String(v) })), read: (v) => (v.trim() ? readAmps(v) : 0) });
    const size = el('select', { 'data-key': 'size', onchange: () => put({ size: size.value }) }, [...new Set(['', ...SIZES, part.size || ''])].map((v) => el('option', { value: v, selected: v === (part.size || '') }, v || 'Not chosen')));
    const pins = el('select', { 'data-key': 'pins', onchange: () => put({}, { pins: Number(pins.value) }) },
      [[4, '4-pin, on or off'], [5, '5-pin, switches over']].map(([v, text]) => el('option', { value: v, selected: v === c.pins.length }, text)));
    const thin = fuse && c.protects.filter((w) => w.limit > 0 && part.amps > w.limit);
    const open = fuse && c.protects.filter((w) => !w.limit);
    return [head(part.type, c.label || (fuse ? 'Fuse' : 'Relay'), componentText(c)),
      section(null, row('Name', input('label', { placeholder: fuse ? 'Fuel pump fuse' : 'Fuel pump relay', options: () => connectorChoices(labels(), c.label) })),
        row(fuse ? 'Size' : 'Rated for', amps), fuse ? row('Kind', size) : row('Pins', pins)),
      fuse ? section('It protects', c.protects.length ? el('ul.wires', {}, c.protects.map((w) => el('li', {}, el('button', { type: 'button', onclick: () => engine.change({ op: 'select', kind: 'wire', id: w.id }) },
        dot(w.base, w.stripe), el('span', {}, w.text, el('small', {}, w.limit ? `Up to ${ampsText(w.limit)}${thin.includes(w) ? ', less than the fuse' : ''}` : 'No limit set')))))) : el('p.explain', {}, 'Nothing yet. Draw a wire from Power out.'),
      c.protects.length && part.amps ? el(thin.length ? 'p.fit.poor' : open.length ? 'p.explain' : 'p.fit.good', {}, thin.length ? icon('warn') : open.length ? null : icon('check'),
        thin.length ? 'A wire could burn before this fuse blows' : open.length ? 'Pick a wire to say what it may carry. Then this fuse is checked against it.' : 'The fuse blows before any of these wires is overloaded') : null)
        : section(null, el('p.explain', {}, 'Power on the coil (85 and 86) joins 30 to 87. Check the pin numbers on your relay: some small ones are numbered 1 to 5.')),
      el('section.pinlist', {}, el('div.label', {}, el('h3', {}, 'Pins'), el('button.small', { type: 'button', onclick: () => act.editPins(c.id) }, icon('grow'), 'Edit pins')),
        el('ol', {}, c.pins.map((p, i) => el('li', { class: p.wires.length ? null : 'spare' }, el('button', { type: 'button', onclick: () => (p.wires.length ? engine.change({ op: 'select', kind: 'wire', id: p.wires[0].id }) : act.editPins(c.id)) },
          el('b', {}, p.label), p.wires.length ? p.wires.slice(0, 3).map((w) => dot(w.base, w.stripe)) : el('span.dot.empty'), el('span', {}, p.circuitText || pinHint(part, jobs[i]))))))),
      section('Parts', row(fuse ? 'Fuse' : 'Relay', field('partNumber', { placeholder: 'Part number' })), shopLinks(part.partNumber), row(fuse ? 'Holder' : 'Socket', input('partNumber', { placeholder: 'Part number' })), shopLinks(c.partNumber)),
      section(null, row('Notes', input('notes', { area: true })), deep(toggle('factory', fuse ? 'Factory fuse' : 'Factory relay', 'Already in the vehicle: not bought or counted'), c.factory))];
  }

  // A module can do more with later firmware (web/blocks.js). Picking one changes what its pins are called.
  function firmware(c) {
    const { block } = c;
    if (!block?.firmwares?.length) return null;
    const pick = el('select', { 'data-key': 'firmware' }, el('option', { value: '' }, 'Baseline, or not sure'), block.firmwares.map((f) => el('option', { value: f }, `${f} or later`)));
    pick.value = block.firmware || '';
    pick.onchange = () => dispatchEvent(new CustomEvent('pickfirmware', { detail: { block, firmware: pick.value } }));
    return section(null, row('Firmware', pick, `Of the ${block.name}`));
  }

  // Several loose wires can become one cable.
  function group(items) {
    const make = (preset) => engine.change({ op: 'makeCable', wires: items.map((w) => w.id), preset });
    const pair = items.length === 2;
    const choice = (title, text, preset, icon2) => el('button.choice', { type: 'button', onclick: () => make(preset) }, icon(icon2), el('span', {}, el('strong', {}, title), el('small', {}, text)));
    return section('Make a cable', pair ? choice('CAN pair', 'Twisted once an inch', 'can', 'cable') : null, pair ? choice('Shielded pair', 'Twisted, with a shield and drain wire', 'shielded', 'segment') : null,
      choice(pair ? 'Plain twisted pair' : `Cable of ${items.length} wires`, pair ? 'Set the rest yourself' : 'Twisted; add a shield or jacket after', '', 'harness'));
  }

  function twistNote(wires) {
    const p = plan(wires);
    const size = `${lengthText(p.across, data.units, data.units === 'in' ? 3 : 1)} ${data.units}`;
    const counts = [p.core, ...p.layers.map((l) => l.items)].map((l) => l.length).join(' + ');
    return [el('p.explain', {}, `${counts} in ${p.layers.length + 1} layers, ${size} across`, p.fillers ? ` with ${p.fillers} filler${p.fillers > 1 ? 's' : ''}` : '', '.'),
      el('button.small', { type: 'button', onclick: () => showPlan(p, `${data.summary.from} to ${data.summary.to}`, data.units) }, 'Show the layers')];
  }

  // The bundle cut through: every wire in its color, packed round.
  function bundle(wires) {
    const NS = 'http://www.w3.org/2000/svg';
    const spots = [[0, 0]];
    for (let ring = 1; spots.length < wires.length; ring++)
      for (let side = 0; side < 6; side++)
        for (let step = 0; step < ring; step++) {
          const a = (side * Math.PI) / 3;
          const b = ((side + 2) * Math.PI) / 3;
          spots.push([2 * (ring * Math.cos(a) + step * Math.cos(b)), 2 * (ring * Math.sin(a) + step * Math.sin(b))]);
        }
    spots.length = wires.length;
    spots.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
    const reach = Math.max(...spots.map((p) => Math.hypot(...p))) + 1.5;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `${-reach} ${-reach} ${2 * reach} ${2 * reach}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'The bundle in cross-section');
    const circle = (x, y, r, fill, cls) => {
      const c = document.createElementNS(NS, 'circle');
      for (const [k, v] of Object.entries({ cx: x, cy: y, r, fill, class: cls })) c.setAttribute(k, v);
      svg.append(c);
    };
    circle(0, 0, reach - 0.25, 'none', 'jacket');
    wires.forEach((w, i) => {
      circle(...spots[i], 0.94, paint(w.base) || '#8c8c8c', 'insulation');
      if (paint(w.stripe)) circle(...spots[i], 0.68, paint(w.stripe), 'insulation');
      circle(...spots[i], 0.46, '#c77b45', 'copper');
    });
    return svg;
  }

  // ---- drawing it ----
  function draw(force = false) {
    const now = engine.selection();
    if (!now) return;
    data = now;
    act.problems(now.problems);
    const next = `${now.kind} ${ids().join()}`;
    const active = box.contains(document.activeElement) ? document.activeElement : null;
    // Someone is typing here: their text comes first. It is stored when they leave the field.
    if (!force && next === key && active?.isBusy?.()) return;
    const place = active?.dataset.key;
    const scroll = box.scrollTop;
    const same = next === key;
    box.replaceChildren(...views[now.kind](now.items || []).filter(Boolean), simpleSwitch());
    key = next;
    box.scrollTop = same ? scroll : 0;
    if (!same && !matchMedia('(prefers-reduced-motion: reduce)').matches) box.animate([{ opacity: 0.2, transform: 'translateX(6px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'ease-out' });
    if (same && place) box.querySelector(`[data-key="${CSS.escape(place)}"]`)?.focus({ preventScroll: true });
  }
  addEventListener('tbhchange', () => setTimeout(draw));
  draw();
  return { draw, data: () => data };
}
