/* Загрузчик библиотеки для карточек и UI kit.
   Если собранный бандл (_ds_bundle.js) уже определил пространство имён — используем его.
   Иначе подгружаем исходные .jsx, транспилируем Babel и публикуем как window.TTL. */
(function () {
  var script = document.currentScript;
  var root = new URL('../', script.src).href;
  var FILES = [
  "components/icons/Icon.jsx",
  "components/actions/Button.jsx",
  "components/actions/IconButton.jsx",
  "components/actions/OverflowMenu.jsx",
  "components/actions/SplitButton.jsx",
  "components/forms/Checkbox.jsx",
  "components/forms/Field.jsx",
  "components/forms/FileUpload.jsx",
  "components/forms/MultiSelect.jsx",
  "components/forms/RadioGroup.jsx",
  "components/forms/SearchableSelect.jsx",
  "components/forms/Select.jsx",
  "components/forms/Switch.jsx",
  "components/forms/TextInput.jsx",
  "components/forms/Textarea.jsx",
  "components/feedback/Alert.jsx",
  "components/feedback/EmptyState.jsx",
  "components/feedback/ProgressBar.jsx",
  "components/feedback/Skeleton.jsx",
  "components/feedback/Spinner.jsx",
  "components/feedback/Toast.jsx",
  "components/feedback/ValidationSummary.jsx",
  "components/navigation/BackLink.jsx",
  "components/navigation/Breadcrumb.jsx",
  "components/navigation/MobileDrawer.jsx",
  "components/navigation/PageHeader.jsx",
  "components/navigation/Pagination.jsx",
  "components/navigation/Sidebar.jsx",
  "components/navigation/SidebarLink.jsx",
  "components/navigation/Tabs.jsx",
  "components/navigation/Topbar.jsx",
  "components/data/Avatar.jsx",
  "components/data/Card.jsx",
  "components/data/CountBadge.jsx",
  "components/data/DataTable.jsx",
  "components/data/DefinitionList.jsx",
  "components/data/FilterBar.jsx",
  "components/data/MetricCard.jsx",
  "components/data/SortableHeader.jsx",
  "components/data/StatusBadge.jsx",
  "components/hr/ApprovalCard.jsx",
  "components/hr/ApprovalTimeline.jsx",
  "components/hr/BirthdayCalendar.jsx",
  "components/hr/BirthdayItem.jsx",
  "components/hr/DocumentRow.jsx",
  "components/hr/DragHandle.jsx",
  "components/hr/EmployeeCard.jsx",
  "components/hr/EmployeeRow.jsx",
  "components/hr/OrgTree.jsx",
  "components/hr/PhotoEditor.jsx",
  "components/hr/StaffingUnitRow.jsx",
  "components/hr/VacancyItem.jsx",
  "components/overlay/ConfirmDialog.jsx",
  "components/overlay/Dialog.jsx",
  "components/overlay/DropdownMenu.jsx",
  "components/overlay/Popover.jsx",
  "components/overlay/SidePanel.jsx",
  "components/overlay/Tooltip.jsx",
  "components/brand/OrganizationLogo.jsx",
  "components/brand/ProfileHeader.jsx",
  "components/forms/DatePicker.jsx",
  "components/forms/DateRangePicker.jsx",
  "components/forms/PhoneInput.jsx",
  "components/navigation/Stepper.jsx",
  "components/navigation/Accordion.jsx",
  "components/actions/TextLink.jsx",
  "components/data/Tag.jsx",
  "components/data/Divider.jsx",
  "components/data/Kbd.jsx",
  "components/data/BulkActionBar.jsx",
  "components/data/ColumnSettings.jsx",
  "components/data/BarChart.jsx",
  "components/feedback/NotificationList.jsx",
  "components/overlay/CommandPalette.jsx",
  "components/hr/PrintSheet.jsx"
];
  function findNS() {
    var keys = Object.keys(window);
    for (var i = 0; i < keys.length; i++) {
      try {
        var v = window[keys[i]];
        if (v && typeof v === 'object' && v !== window && v.Button && v.DataTable && v.OrgTree) return v;
      } catch (e) { /* cross-origin frames */ }
    }
    return null;
  }
  window.TTLReady = new Promise(function (resolve, reject) {
    function fromSource() {
    Promise.all(FILES.map(function (f) { return fetch(root + f).then(function (r) { return r.text(); }); }))
      .then(function (texts) {
        var names = [];
        var body = texts.map(function (t) {
          t.replace(/export (?:function|const) (\w+)/g, function (m, n) { names.push(n); return m; });
          return t.replace(/^import .*$/gm, '').replace(/export function /g, 'function ').replace(/export const /g, 'const ');
        }).join('\n');
        var src = 'window.__TTL_LIB = (function(){\n' + body + '\nreturn {' + names.join(',') + '};\n})();';
        var out = Babel.transform(src, { presets: ['react'], sourceType: 'script' }).code;
        new Function('React', out)(React);
        var lib = window.__TTL_LIB;
        window.TTL = lib;
        resolve(lib);
      })
      .catch(function (e) { console.error('TTL loader', e); reject(e); });
    }
    var ns = findNS();
    if (ns) { window.TTL = ns; resolve(ns); return; }
    fetch(root + '_ds_bundle.js', { method: 'HEAD' }).then(function (r) {
      if (!r.ok) return fromSource();
      var s = document.createElement('script');
      s.src = root + '_ds_bundle.js';
      s.onload = function () { var n = findNS(); if (n) { window.TTL = n; resolve(n); } else fromSource(); };
      s.onerror = fromSource;
      document.head.appendChild(s);
    }, fromSource);
  });
})();
