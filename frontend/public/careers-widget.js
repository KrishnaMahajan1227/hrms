/* HR Suite careers widget. Add to any website:
 *   <div id="hr-careers"></div>
 *   <script src="https://YOUR-HR-SUITE/careers-widget.js" data-company="WORKSPACE_ID" async></script>
 * Optional: data-title, data-accent="#06675c", data-target="element-id",
 *           data-api="https://api-host", data-general="off" (no general applications).
 * Department cards: any element on the page with data-team="Engineering" filters the list to
 * that team. A ".dept-card__count" or "[data-team-count]" inside it shows the open positions.
 */
(function () {
  'use strict';
  function mount(options) {
    var host = options.target;
    if (!host || host.shadowRoot) return;
    var api = String(options.api || '').replace(/\/+$/, '');
    var company = options.company || '';
    var general = options.general !== 'off';
    var root = host.attachShadow({ mode: 'open' });
    var accent = /^#[0-9a-f]{3,8}$/i.test(options.accent || '') ? options.accent : '#06675c';

    function el(tag, attrs, children) {
      var node = document.createElement(tag);
      Object.keys(attrs || {}).forEach(function (key) {
        if (key === 'text') node.textContent = attrs[key];
        else if (key.slice(0, 2) === 'on') node.addEventListener(key.slice(2), attrs[key]);
        else node.setAttribute(key, attrs[key]);
      });
      (children || []).forEach(function (child) { if (child) node.appendChild(child); });
      return node;
    }

    var style = el('style', { text:
      ':host{display:block;color:#173330;font-family:inherit;line-height:1.5;text-align:left}' +
      '*{box-sizing:border-box}h2{margin:0 0 16px;font-size:1.6em}h3{margin:0;font-size:1.1em}' +
      '.job,.panel,.note{border:1px solid #dce5e2;border-radius:14px;background:#fff;padding:18px 20px;margin:0 0 12px}' +
      '.row{display:flex;gap:14px;justify-content:space-between;align-items:center;flex-wrap:wrap}' +
      '.meta{color:#536965;font-size:.9em;margin-top:2px}.body{white-space:pre-line;margin:12px 0 0;font-size:.95em}' +
      'button{font:inherit;font-weight:600;cursor:pointer;border-radius:9px;padding:10px 18px;border:1px solid ' + accent + '}' +
      '.primary{background:' + accent + ';color:#fff}.plain{background:#fff;color:' + accent + '}' +
      'button:disabled{opacity:.6;cursor:wait}button:focus-visible,input:focus,textarea:focus{outline:3px solid ' + accent + '55}' +
      '.actions{display:flex;gap:8px;flex-wrap:wrap}label{display:block;font-weight:600;font-size:.9em;margin:0 0 12px}' +
      'input,textarea{display:block;width:100%;margin-top:4px;font:inherit;font-weight:400;color:inherit;background:#fff;border:1px solid #bbcfc9;border-radius:8px;padding:10px 12px}' +
      '.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));column-gap:14px}' +
      '.trap{position:absolute;left:-9999px}.error{color:#a4221c;margin:0 0 12px}.done{border-color:' + accent + '}' });
    var box = el('div');
    root.appendChild(style);
    root.appendChild(box);

    function show(nodes) {
      box.textContent = '';
      if (options.title !== '') box.appendChild(el('h2', { text: options.title || 'Current openings' }));
      nodes.forEach(function (node) { if (node) box.appendChild(node); });
    }

    function request(path, init) {
      return fetch(api + path, init).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) throw new Error(data.message || 'Something went wrong. Please try again.');
          return data;
        });
      });
    }

    var jobs = [];
    var team = '';
    var cards = [];

    function sameTeam(job, value) {
      return String(job.team || '').trim().toLowerCase() === String(value || '').trim().toLowerCase();
    }

    function markCards() {
      cards.forEach(function (card) {
        card.setAttribute('aria-pressed', String(Boolean(team) && card.getAttribute('data-team') === team));
      });
    }

    function pick(value) {
      team = value;
      markCards();
      list();
      host.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // The website's own department cards; only their count and pressed state are touched.
    function wireCards() {
      cards = Array.prototype.slice.call(document.querySelectorAll('[data-team]'));
      cards.forEach(function (card) {
        var value = card.getAttribute('data-team');
        var count = card.querySelector('[data-team-count], .dept-card__count');
        if (count) count.textContent = '(' + jobs.filter(function (job) { return sameTeam(job, value); }).length + ')';
        card.addEventListener('click', function () { pick(team === value ? '' : value); });
      });
      markCards();
    }

    function meta(job) {
      return [job.team, job.workLocation, job.employmentType, job.experience].filter(Boolean).join(' · ');
    }

    function list(focusId) {
      var shown = team ? jobs.filter(function (job) { return sameTeam(job, team); }) : jobs;
      var items = shown.map(function (job) {
        var details = el('div', { class: 'body' });
        details.hidden = true;
        details.textContent = [job.description, job.requirements && 'Requirements:\n' + job.requirements]
          .filter(Boolean).join('\n\n');
        var toggle = details.textContent && el('button', { type: 'button', class: 'plain', 'aria-expanded': 'false',
          text: 'Details', onclick: function () {
            details.hidden = !details.hidden;
            toggle.setAttribute('aria-expanded', String(!details.hidden));
          } });
        return el('div', { class: 'job' }, [
          el('div', { class: 'row' }, [
            el('div', {}, [el('h3', { text: job.title }), el('div', { class: 'meta', text: meta(job) })]),
            el('div', { class: 'actions' }, [toggle, el('button', { type: 'button', class: 'primary', text: 'Apply',
              'data-job': job._id, onclick: function () { form(job); } })]),
          ]),
          details,
        ]);
      });
      if (!shown.length) items.push(el('div', { class: 'note',
        text: team ? 'There are no open positions in ' + team + ' right now.' : 'There are no open positions right now.' }));
      if (team) items.unshift(el('p', {}, [el('button', { type: 'button', class: 'plain', text: 'Show all teams',
        onclick: function () { pick(''); } })]));
      if (general) items.push(el('button', { type: 'button', class: 'plain',
        text: 'Send a general application', onclick: function () { form(null); } }));
      show(items);
      if (focusId) {
        var back = box.querySelector('[data-job="' + focusId + '"]');
        if (back) back.focus();
      }
    }

    function field(label, attrs, tag) {
      var input = el(tag || 'input', attrs);
      return { input: input, node: el('label', { text: label }, [input]) };
    }

    function form(job) {
      var name = field('Full name *', { required: '', maxlength: '120', autocomplete: 'name' });
      var email = field('Email *', { type: 'email', required: '', autocomplete: 'email' });
      var phone = field('Phone', { type: 'tel', maxlength: '30', autocomplete: 'tel' });
      var file = field('Resume (PDF or Word, up to 2 MB)', { type: 'file', accept: '.pdf,.doc,.docx' });
      var link = field('Or a resume / portfolio link', { type: 'url', maxlength: '500', placeholder: 'https://' });
      var notes = field('Message', { rows: '4', maxlength: '3000' }, 'textarea');
      var trap = el('input', { class: 'trap', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
      var error = el('p', { class: 'error', role: 'alert' });
      var send = el('button', { type: 'submit', class: 'primary', text: 'Submit application' });

      function fail(message) {
        error.textContent = message;
        send.disabled = false;
        send.textContent = 'Submit application';
      }

      function post(resume) {
        request('/api/public/candidates/apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tenantId: company, jobId: job ? job._id : '', name: name.input.value,
            email: email.input.value, phone: phone.input.value, resumeUrl: link.input.value,
            notes: notes.input.value, website: trap.value, resume: resume }),
        }).then(function () {
          show([el('div', { class: 'panel done', role: 'status' }, [
            el('h3', { text: 'Application received' }),
            el('p', { text: 'Thank you. The hiring team will contact you if your profile is shortlisted.' }),
            el('button', { type: 'button', class: 'plain', text: 'Back to openings', onclick: function () { list(); } }),
          ])]);
        }).catch(function (e) { fail(e.message === 'Failed to fetch' ? 'Could not reach the server. Please try again.' : e.message); });
      }

      var node = el('form', { class: 'panel', onsubmit: function (event) {
        event.preventDefault();
        error.textContent = '';
        var chosen = file.input.files[0];
        if (chosen && chosen.size > 2 * 1024 * 1024) return fail('Resume must be 2 MB or smaller');
        send.disabled = true;
        send.textContent = 'Sending…';
        if (!chosen) return post();
        var reader = new FileReader();
        reader.onload = function () { post({ filename: chosen.name, data: String(reader.result).split(',')[1] }); };
        reader.onerror = function () { fail('Could not read that file'); };
        reader.readAsDataURL(chosen);
      } }, [
        el('div', { class: 'row' }, [
          el('div', {}, [el('h3', { text: job ? 'Apply for ' + job.title : 'General application' }),
            el('div', { class: 'meta', text: job ? meta(job) : '' })]),
          el('button', { type: 'button', class: 'plain', text: 'Back', onclick: function () { list(job && job._id); } }),
        ]),
        el('p', { class: 'meta', text: 'Fields marked * are required.' }),
        el('div', { class: 'grid' }, [name.node, email.node, phone.node, file.node]),
        link.node, notes.node, trap, error, send,
      ]);
      show([node]);
      name.input.focus();
    }

    function load() {
      if (!company) return show([el('div', { class: 'note', text: 'No company is set for this careers page.' })]);
      show([el('div', { class: 'note', text: 'Loading openings…' })]);
      request('/api/public/jobs?tenantId=' + encodeURIComponent(company))
        .then(function (rows) { jobs = Array.isArray(rows) ? rows : []; list(); wireCards(); })
        .catch(function () {
          show([el('div', { class: 'note' }, [el('p', { text: 'Openings could not be loaded.' }),
            el('button', { type: 'button', class: 'plain', text: 'Try again', onclick: load })])]);
        });
    }
    load();
  }

  window.HRCareers = { mount: mount };

  var script = document.currentScript;
  if (!script || !script.getAttribute('data-company')) return;
  function start() {
    var target = document.getElementById(script.getAttribute('data-target') || 'hr-careers');
    if (!target) {
      target = document.createElement('div');
      script.parentNode.insertBefore(target, script);
    }
    mount({ target: target, company: script.getAttribute('data-company'),
      api: script.getAttribute('data-api') || new URL(script.src, window.location.href).origin,
      title: script.hasAttribute('data-title') ? script.getAttribute('data-title') : undefined,
      accent: script.getAttribute('data-accent'), general: script.getAttribute('data-general') });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
