// Extension Panel Manager

import { t } from '../../../i18n.js';

const STORAGE_KEY = 'ext_panel_manager_state';
const AUTHOR_PORTFOLIO_URL = 'https://classy-christmas-5c1.notion.site/Rainori-4188b3769594807babe7d3fd4074d118';
const versionInfo = fetch(new URL('manifest.json', import.meta.url))
    .then(r => r.json())
    .then(m => `v${m.version} © <a href="${AUTHOR_PORTFOLIO_URL}" target="_blank" rel="noopener">${m.author}</a>`);
const columns = [document.getElementById('extensions_settings'), document.getElementById('extensions_settings2')];
let isEditing = false;
let snapshot = null;
let dragSrc = null;
const markedPanels = new Map();
const movedPanels = new Map();
let hiddenFloatingElements = new Set();

function loadState() {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    } catch {
        return {};
    }
}

function saveState(state) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// 沒有 ID 的面板不參與管理，以免重新載入後對應到不同面板。
function getManagedItems() {
    return columns.flatMap(col => Array.from(col.children).filter(el => el.id && el.querySelector('.inline-drawer-header')));
}

function findManagedContainer(target) {
    let cur = target instanceof Element ? target : target?.parentElement;
    while (cur && !columns.includes(cur)) {
        if (columns.includes(cur.parentElement)) {
            return cur.id && (cur.querySelector('.inline-drawer-header') || movedPanels.has(cur)) ? cur : null;
        }
        cur = cur.parentElement;
    }
    return null;
}

function findFloatingRoot(node) {
    let candidate = null;
    let cur = node.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
        if (columns.some(col => cur.contains(col))) break;
        const style = getComputedStyle(cur);
        if (style.pointerEvents === 'none') break;
        if (!cur.closest('.ext-panel-floating-hidden')) {
            const rect = cur.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) break;
        }
        if (style.position === 'fixed' || style.position === 'absolute') {
            candidate = cur;
        }
        cur = cur.parentElement;
    }
    return candidate || node;
}

function syncPoppedOutVisibility() {
    for (const [container, nodes] of movedPanels) {
        if (!container.isConnected) {
            movedPanels.delete(container);
            continue;
        }
        for (const node of nodes) {
            if (!node.isConnected || container.contains(node)) {
                nodes.delete(node);
            }
        }
        if (nodes.size === 0) movedPanels.delete(container);
    }

    if (isEditing) return;

    const rootUsage = new Map();
    for (const [container, nodes] of movedPanels) {
        const isHidden = container.classList.contains('ext-panel-hidden');
        for (const node of nodes) {
            const root = findFloatingRoot(node);
            let entry = rootUsage.get(root);
            if (!entry) {
                entry = { hiddenNodes: [], hasVisible: false };
                rootUsage.set(root, entry);
            }
            if (isHidden) entry.hiddenNodes.push(node);
            else entry.hasVisible = true;
        }
    }

    const nextHidden = new Set();
    for (const [root, { hiddenNodes, hasVisible }] of rootUsage) {
        if (hiddenNodes.length === 0) continue;
        if (!hasVisible) nextHidden.add(root);
        else hiddenNodes.forEach(node => nextHidden.add(node));
    }

    for (const el of hiddenFloatingElements) {
        if (!nextHidden.has(el)) el.classList.remove('ext-panel-floating-hidden');
    }
    for (const el of nextHidden) {
        if (!hiddenFloatingElements.has(el)) el.classList.add('ext-panel-floating-hidden');
    }
    hiddenFloatingElements = nextHidden;
}

function handlePopoutMutations(mutations) {
    let changed = false;
    for (const mutation of mutations) {
        const container = findManagedContainer(mutation.target);
        if (!container) continue;
        for (const node of mutation.removedNodes) {
            if (node instanceof Element && node.isConnected && !columns.some(col => col.contains(node))) {
                let nodes = movedPanels.get(container);
                if (!nodes) {
                    nodes = new Set();
                    movedPanels.set(container, nodes);
                }
                nodes.add(node);
                changed = true;
            }
        }
        if (mutation.addedNodes.length > 0 && movedPanels.has(container)) {
            changed = true;
        }
    }
    if (changed) syncPoppedOutVisibility();
}

function applyStoredState() {
    if (isEditing) return;

    const stored = loadState();
    const items = getManagedItems();
    const byId = new Map(items.map(el => [el.id, el]));
    const hidden = new Set(stored.hidden || []);
    items.forEach(el => el.classList.toggle('ext-panel-hidden', hidden.has(el.id)));
    syncPoppedOutVisibility();

    const ordered = [[], []];
    (stored.order || []).forEach(({ id, col }) => {
        const el = byId.get(id);
        if (!el) return;
        ordered[col === 2 ? 1 : 0].push(el);
        byId.delete(id);
    });
    const savedPanels = new Set(ordered.flat());
    // 已儲存面板依序填入目標欄既有的位置，多出的面板附加在後。
    const layouts = columns.map((col, index) => {
        const panels = ordered[index];
        let next = 0;
        const children = Array.from(col.children).filter(el => !savedPanels.has(el) || panels.includes(el));
        const layout = children.map(el => savedPanels.has(el) ? panels[next++] : el);
        return layout.concat(panels.slice(next));
    });

    // 只移動已儲存的面板，保留其他子元素的相對位置。
    layouts.forEach((layout, index) => {
        const col = columns[index];
        let next = null;
        for (const el of layout.reverse()) {
            if (savedPanels.has(el) && (el.parentElement !== col || el.nextElementSibling !== next)) {
                col.insertBefore(el, next);
            }
            next = el;
        }
    });
}

const observer = new MutationObserver(() => applyStoredState());

function collapseAllDrawers() {
    document.querySelectorAll('#extensions_settings .inline-drawer-content, #extensions_settings2 .inline-drawer-content').forEach(content => {
        if (content.style.display === 'none') return;
        content.style.display = 'none';
        const icon = content.previousElementSibling?.querySelector('.inline-drawer-icon');
        if (icon) {
            icon.classList.remove('up', 'fa-circle-chevron-up');
            icon.classList.add('down', 'fa-circle-chevron-down');
        }
    });
}

function enterEditMode() {
    if (isEditing) return;
    isEditing = true;
    const items = getManagedItems();
    snapshot = {
        children: columns.map(col => Array.from(col.childNodes)),
        hidden: new Map(items.map(el => [el, el.classList.contains('ext-panel-hidden')])),
    };

    collapseAllDrawers();
    columns.forEach(col => col.classList.add('ext-panel-editing'));
    items.forEach(container => {
        const header = container.querySelector('.inline-drawer-header');
        markedPanels.set(container, { header, draggable: header.getAttribute('draggable') });
        container.classList.add('ext-panel-managed');
        header.draggable = true;
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'ext-panel-checkbox';
        checkbox.checked = !container.classList.contains('ext-panel-hidden');
        checkbox.title = t`顯示此面板`;
        checkbox.onclick = e => e.stopPropagation();
        checkbox.onchange = () => {
            container.classList.toggle('ext-panel-hidden', !checkbox.checked);
            updateEditCount();
        };
        header.insertBefore(checkbox, header.firstChild);
    });

    const group = document.createElement('div');
    group.id = 'ext-panel-edit-controls';
    group.innerHTML = `
        <span id="ext-panel-edit-count"></span>
        <button id="ext-panel-save" type="button" title="${t`儲存`}" class="menu_button menu_button_icon">
            <i class="fa-solid fa-check"></i>
        </button>
        <button id="ext-panel-cancel" type="button" title="${t`取消`}" class="menu_button menu_button_icon">
            <i class="fa-solid fa-xmark"></i>
        </button>
        <span id="ext-panel-version-info"></span>`;
    document.getElementById('ext-panel-manage-btn').replaceWith(group);
    group.querySelector('#ext-panel-save').onclick = confirmEditMode;
    group.querySelector('#ext-panel-cancel').onclick = cancelEditMode;
    versionInfo.then(html => { group.querySelector('#ext-panel-version-info').innerHTML = html; });
    updateEditCount();
}

function managedTarget(e) {
    const panel = e.target.closest('.ext-panel-managed');
    return panel?.parentElement === e.currentTarget ? panel : null;
}

function clearDragIndicators() {
    columns.forEach(col => col.querySelectorAll('.ext-panel-drag-over').forEach(el => el.classList.remove('ext-panel-drag-over')));
}

function onDragStart(e) {
    const panel = managedTarget(e);
    if (!isEditing || !panel || e.target !== markedPanels.get(panel)?.header) return;
    dragSrc = panel;
    panel.classList.add('ext-panel-dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', panel.id);
}

function onDragOver(e) {
    if (!isEditing || !dragSrc) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    clearDragIndicators();
    const panel = managedTarget(e);
    if (panel && panel !== dragSrc) panel.classList.add('ext-panel-drag-over');
}

function onDragLeave(e) {
    const panel = managedTarget(e);
    if (panel && !panel.contains(e.relatedTarget)) panel.classList.remove('ext-panel-drag-over');
}

function onDrop(e) {
    if (!isEditing || !dragSrc) return;
    e.preventDefault();
    const panel = managedTarget(e);
    if (panel && panel !== dragSrc) {
        const range = document.createRange();
        range.selectNodeContents(panel);
        const rect = range.getBoundingClientRect();
        e.currentTarget.insertBefore(dragSrc, e.clientY < rect.top + rect.height / 2 ? panel : panel.nextSibling);
    } else if (!panel) {
        e.currentTarget.appendChild(dragSrc);
    }
    clearDragIndicators();
}

function onDragEnd() {
    dragSrc?.classList.remove('ext-panel-dragging');
    dragSrc = null;
    clearDragIndicators();
}

function blockHeaderClick(e) {
    if (isEditing && managedTarget(e) && e.target.closest('.inline-drawer-header') && !e.target.closest('.ext-panel-checkbox')) {
        e.stopPropagation();
        e.preventDefault();
    }
}

function updateEditCount() {
    const items = Array.from(markedPanels.keys());
    const visible = items.filter(el => !el.classList.contains('ext-panel-hidden')).length;
    document.getElementById('ext-panel-edit-count').textContent = t`顯示 ${visible} / ${items.length}`;
}

function confirmEditMode() {
    if (!isEditing) return;
    const items = getManagedItems().filter(el => markedPanels.has(el));
    const currentIds = new Set(items.map(el => el.id));
    const stored = loadState();
    const order = items.map(el => ({ id: el.id, col: columns.indexOf(el.parentElement) + 1 }));
    let next = 0;
    const mergedOrder = (stored.order || []).map(entry => currentIds.has(entry.id) ? order[next++] : entry);
    const hidden = (stored.hidden || []).filter(id => !currentIds.has(id));
    items.forEach(el => {
        if (el.classList.contains('ext-panel-hidden')) hidden.push(el.id);
    });
    saveState({ hidden, order: mergedOrder.concat(order.slice(next)) });
    snapshot = null;
    cleanupEditUI();
    toastr?.success(t`面板設定已儲存`);
}

function cancelEditMode() {
    if (!isEditing) return;
    snapshot.children.forEach((children, index) => children.forEach(node => columns[index].appendChild(node)));
    snapshot.hidden.forEach((hidden, el) => el.classList.toggle('ext-panel-hidden', hidden));
    snapshot = null;
    cleanupEditUI();
    toastr?.info(t`已取消，還原至修改前`);
}

function cleanupEditUI() {
    const hasNewPanels = getManagedItems().some(el => !markedPanels.has(el));
    columns.forEach(col => col.classList.remove('ext-panel-editing'));
    markedPanels.forEach(({ header, draggable }, panel) => {
        panel.classList.remove('ext-panel-managed', 'ext-panel-dragging', 'ext-panel-drag-over');
        if (draggable === null) header.removeAttribute('draggable');
        else header.setAttribute('draggable', draggable);
        header.querySelector('.ext-panel-checkbox')?.remove();
    });
    markedPanels.clear();
    dragSrc = null;
    document.getElementById('ext-panel-edit-controls').replaceWith(createManageButton());
    observer.takeRecords();
    isEditing = false;
    if (hasNewPanels) applyStoredState();
    syncPoppedOutVisibility();
}

function createManageButton() {
    const btn = document.createElement('div');
    btn.id = 'ext-panel-manage-btn';
    btn.className = 'menu_button menu_button_icon interactable';
    btn.tabIndex = 0;
    btn.setAttribute('role', 'button');
    btn.title = t`管理擴充功能面板`;
    btn.innerHTML = `<i class="fa-solid fa-table-columns"></i><span>${t`管理面板`}</span>`;
    btn.onclick = enterEditMode;
    return btn;
}

document.getElementById('third_party_extension_button').insertAdjacentElement('afterend', createManageButton());
columns.forEach(col => {
    col.addEventListener('click', blockHeaderClick, true);
    col.addEventListener('dragstart', onDragStart);
    col.addEventListener('dragover', onDragOver);
    col.addEventListener('dragleave', onDragLeave);
    col.addEventListener('drop', onDrop);
    col.addEventListener('dragend', onDragEnd);
});
applyStoredState();
const popoutObserver = new MutationObserver(handlePopoutMutations);
columns.forEach(col => {
    observer.observe(col, { childList: true, subtree: true });
    popoutObserver.observe(col, { childList: true, subtree: true });
});
setTimeout(() => observer.disconnect(), 15000);
