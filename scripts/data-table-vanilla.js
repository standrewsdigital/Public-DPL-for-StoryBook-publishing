(() => {
  const tableSelector = 'table.data-table';
  const missingValuePattern = /^(?:—|–|-|n\/a|not available)$/i;
  let generatedId = 0;

  function initializeTables() {
    document.querySelectorAll(tableSelector).forEach(initializeTable);
  }

  function initializeTable(table) {
    if (table.dataset.tableInitialized === 'true') return;

    const body = table.tBodies[0];
    const headerRow = table.tHead?.rows[0];
    if (!body || !headerRow) return;

    table.dataset.tableInitialized = 'true';
    const headers = Array.from(headerRow.cells);
    const originalRows = Array.from(body.rows).map((element, index) => ({
      element,
      index,
      cells: Array.from(element.cells)
    }));
    const scrollContainer = table.closest('.data-table-scroll') || wrapTable(table);
    const component = table.closest('[data-table-component]') || scrollContainer.parentElement;
    const searchable = table.hasAttribute('data-searchable');
    const sortable = table.hasAttribute('data-sortable');
    const paginated = table.hasAttribute('data-pagination');
    const resizable = table.hasAttribute('data-resizable');
    const pageSizeOptions = parsePageSizes(table.dataset.pageSizeOptions);
    let pageSize = parsePositiveInteger(table.dataset.pageSize, 10);
    let currentPage = 1;
    let sortState = null;
    let rowsNeedSorting = false;
    let searchInput;
    let clearSearchButton;
    let pageSizeSelect;
    let summary;
    let pagination;
    const tableRows = originalRows;
    let searchColumns = [];

    scrollContainer.tabIndex = scrollContainer.hasAttribute('tabindex')
      ? scrollContainer.tabIndex
      : 0;
    if (!scrollContainer.hasAttribute('aria-label')) {
      const caption = table.caption?.textContent.trim();
      scrollContainer.setAttribute(
        'aria-label',
        caption ? `${caption}. Scroll to view all columns.` : 'Scrollable table'
      );
    }

    if (searchable) {
      searchColumns = headers
        .map((header, index) => header.dataset.searchable !== 'false' ? index : -1)
        .filter(index => index !== -1);
    }

    if (sortable) {
      headers.forEach((header, columnIndex) => {
        if (header.dataset.sortable === 'false') return;
        makeSortableHeader(header, () => {
          const type = (header.dataset.sortType || 'text').toLowerCase();
          const direction = sortState?.columnIndex === columnIndex && sortState.direction === 1
            ? -1
            : 1;
          sortState = { columnIndex, direction, type };
          rowsNeedSorting = true;
          render();
        });
      });
    }

    if (resizable) addResizeControls(table, headers);

    if (searchable || (paginated && table.hasAttribute('data-page-size-selector'))) {
      const controls = document.createElement('div');
      controls.className = 'data-table-controls';

      if (searchable) {
        const searchField = document.createElement('div');
        searchField.className = 'form-group data-table-search';

        searchInput = document.createElement('input');
        searchInput.className = 'form-input';
        searchInput.type = 'search';
        searchInput.id = `data-table-search-${table.id || ++generatedId}`;
        searchInput.autocomplete = 'off';

        const label = document.createElement('label');
        label.className = 'form-input-label';
        label.htmlFor = searchInput.id;
        label.textContent = `Search ${table.caption?.textContent.trim() || 'this table'}`;

        const inputGroup = document.createElement('div');
        inputGroup.className = 'data-table-search-input';
        inputGroup.append(searchInput);

        clearSearchButton = document.createElement('button');
        clearSearchButton.className = 'btn white';
        clearSearchButton.type = 'button';
        clearSearchButton.textContent = 'Clear search';
        clearSearchButton.disabled = true;
        inputGroup.append(clearSearchButton);

        searchField.append(label, inputGroup);
        controls.append(searchField);
      }

      if (paginated && table.hasAttribute('data-page-size-selector')) {
        const pageSizeField = document.createElement('div');
        pageSizeField.className = 'form-group data-table-page-size';

        const label = document.createElement('label');
        pageSizeSelect = document.createElement('select');
        pageSizeSelect.id = `data-table-page-size-${table.id || ++generatedId}`;
        label.htmlFor = pageSizeSelect.id;
        label.textContent = 'Rows per page';

        pageSizeSelect.className = 'form-input form-input-auto';
        pageSizeSelect.setAttribute('aria-label', 'Rows per page');
        pageSizeOptions.forEach(size => {
          const option = document.createElement('option');
          option.value = String(size);
          option.textContent = String(size);
          option.selected = size === pageSize;
          pageSizeSelect.append(option);
        });
        if (!pageSizeOptions.includes(pageSize)) {
          const option = document.createElement('option');
          option.value = String(pageSize);
          option.textContent = String(pageSize);
          option.selected = true;
          pageSizeSelect.append(option);
        }

        pageSizeField.append(label, pageSizeSelect);
        controls.append(pageSizeField);
      }

      component.insertBefore(controls, scrollContainer);
    }

    summary = document.createElement('p');
    summary.className = 'data-table-summary';
    summary.setAttribute('aria-live', 'polite');
    summary.setAttribute('aria-atomic', 'true');
    component.insertBefore(summary, scrollContainer.nextSibling);

    if (paginated) {
      pagination = document.createElement('nav');
      pagination.className = 'pagination';
      pagination.setAttribute('aria-label', 'Table pagination');
      component.insertBefore(pagination, summary.nextSibling);
    }

    if (searchInput) {
      searchInput.addEventListener('input', () => {
        currentPage = 1;
        render();
      });

      clearSearchButton.addEventListener('click', () => {
        searchInput.value = '';
        currentPage = 1;
        render();
        searchInput.focus();
      });
    }

    if (pageSizeSelect) {
      pageSizeSelect.addEventListener('change', () => {
        pageSize = parsePositiveInteger(pageSizeSelect.value, pageSize);
        currentPage = 1;
        render();
      });
    }

    if (pagination) {
      pagination.addEventListener('click', event => {
        const button = event.target.closest('button[data-page-action], button[data-page-number]');
        if (!button || button.disabled) return;

        const focusKey = button.dataset.pageAction
          ? `action-${button.dataset.pageAction}`
          : `page-${button.dataset.pageNumber}`;

        if (button.dataset.pageAction === 'previous') currentPage -= 1;
        else if (button.dataset.pageAction === 'next') currentPage += 1;
        else currentPage = Number(button.dataset.pageNumber);

        render(focusKey);
      });
    }

    function render(focusPaginationControl) {
      const query = searchInput?.value.trim().toLocaleLowerCase() || '';
      let filteredRows = tableRows.filter(row => {
        if (!query) return true;
        return searchColumns.some(columnIndex => {
          const cell = row.cells[columnIndex];
          return cell?.textContent.toLocaleLowerCase().includes(query);
        });
      });

      if (sortState) {
        filteredRows.sort(compareRows);
      }

      if (rowsNeedSorting) {
        tableRows.slice().sort(compareRows).forEach(row => body.append(row.element));
        rowsNeedSorting = false;
      }

      const pageCount = paginated ? Math.ceil(filteredRows.length / pageSize) : 1;
      currentPage = Math.min(Math.max(currentPage, 1), Math.max(pageCount, 1));
      const startIndex = paginated ? (currentPage - 1) * pageSize : 0;
      const visibleRows = paginated
        ? filteredRows.slice(startIndex, startIndex + pageSize)
        : filteredRows;
      const visibleSet = new Set(visibleRows.map(row => row.element));

      originalRows.forEach(row => {
        row.element.hidden = !visibleSet.has(row.element);
      });

      clearSearchButton && (clearSearchButton.disabled = !searchInput.value);
      updateSortHeaders();

      if (filteredRows.length === 0) {
        summary.textContent = query ? 'No entries match your search.' : 'No entries available.';
      } else {
        const firstEntry = paginated ? startIndex + 1 : 1;
        const lastEntry = paginated
          ? Math.min(startIndex + pageSize, filteredRows.length)
          : filteredRows.length;
        summary.textContent = `Showing ${firstEntry} to ${lastEntry} of ${filteredRows.length} entries`;
      }

      if (pagination) renderPagination(pageCount, focusPaginationControl);
    }

    function compareRows(first, second) {
      const firstValue = getCellValue(first.cells[sortState.columnIndex], sortState.type);
      const secondValue = getCellValue(second.cells[sortState.columnIndex], sortState.type);
      const comparison = compareValues(firstValue, secondValue, sortState.type);
      if (comparison === 0) return first.index - second.index;
      if (firstValue.empty || secondValue.empty) return comparison;
      return comparison * sortState.direction;
    }

    function updateSortHeaders() {
      headers.forEach((header, columnIndex) => {
        if (!sortable || header.dataset.sortable === 'false') return;
        const button = header.querySelector('.data-table-sort');
        const icon = button?.querySelector('[data-sort-icon]');
        const label = header.dataset.sortLabel || header.textContent.trim();
        const current = sortState?.columnIndex === columnIndex;
        const direction = current ? sortState.direction : 0;

        header.setAttribute(
          'aria-sort',
          direction === 1 ? 'ascending' : direction === -1 ? 'descending' : 'none'
        );
        if (icon) {
          icon.textContent = direction === 1
            ? 'arrow_upward'
            : direction === -1
              ? 'arrow_downward'
              : 'unfold_more';
        }
        if (button) {
          const state = direction === 1
            ? 'sorted ascending'
            : direction === -1
              ? 'sorted descending'
              : 'not sorted';
          button.setAttribute('aria-label', `${label}, ${state}. Activate to sort.`);
        }
      });
    }

    function renderPagination(pageCount, focusKey) {
      pagination.replaceChildren();
      if (pageCount < 2) return;

      addPageButton('previous', 'Previous', 'chevron_left', currentPage === 1);
      getPageNumbers(currentPage, pageCount).forEach(page => {
        if (page === 'ellipsis') {
          const ellipsis = document.createElement('span');
          ellipsis.className = 'page-link data-table-ellipsis';
          ellipsis.setAttribute('aria-hidden', 'true');
          ellipsis.textContent = '…';
          pagination.append(ellipsis);
          return;
        }

        const button = document.createElement('button');
        button.className = 'page-link';
        button.type = 'button';
        button.textContent = String(page);
        button.dataset.pageNumber = String(page);
        button.setAttribute('aria-label', `Page ${page}`);
        if (page === currentPage) button.setAttribute('aria-current', 'page');
        pagination.append(button);
      });
      addPageButton('next', 'Next', 'chevron_right', currentPage === pageCount);

      if (focusKey) {
        const target = Array.from(pagination.querySelectorAll('button')).find(button => (
          button.dataset.pageAction
            ? `action-${button.dataset.pageAction}` === focusKey
            : `page-${button.dataset.pageNumber}` === focusKey
        ));
        target?.focus();
      }

      function addPageButton(action, label, iconName, disabled) {
        const button = document.createElement('button');
        button.className = 'page-link data-table-page-action';
        button.type = 'button';
        button.dataset.pageAction = action;
        button.disabled = disabled;
        button.setAttribute('aria-label', `${label} page`);

        if (action === 'previous') appendIcon(button, iconName);
        button.append(document.createTextNode(label));
        if (action === 'next') appendIcon(button, iconName);
        pagination.append(button);
      }
    }

    render();
  }

  function wrapTable(table) {
    const scrollContainer = document.createElement('div');
    scrollContainer.className = 'data-table-scroll';
    table.before(scrollContainer);
    scrollContainer.append(table);
    return scrollContainer;
  }

  function makeSortableHeader(header, onSort) {
    const label = header.textContent.trim();
    header.dataset.sortLabel = label;

    const button = document.createElement('button');
    button.className = 'data-table-sort';
    button.type = 'button';
    while (header.firstChild) button.append(header.firstChild);

    const icon = document.createElement('span');
    icon.className = 'material-icons-outlined';
    icon.dataset.sortIcon = '';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = 'unfold_more';
    button.append(icon);

    header.append(button);
    header.setAttribute('aria-sort', 'none');
    button.addEventListener('click', onSort);
  }

  function parsePageSizes(value) {
    const sizes = (value || '5,10,20,50,100')
      .split(',')
      .map(size => Number(size.trim()))
      .filter(size => Number.isInteger(size) && size > 0);
    return [...new Set(sizes)];
  }

  function parsePositiveInteger(value, fallback) {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? number : fallback;
  }

  function getPageNumbers(currentPage, pageCount) {
    if (pageCount <= 7) return Array.from({ length: pageCount }, (_, index) => index + 1);

    const pages = [1];
    if (currentPage > 3) pages.push('ellipsis');
    for (let page = Math.max(2, currentPage - 1); page <= Math.min(pageCount - 1, currentPage + 1); page += 1) {
      pages.push(page);
    }
    if (currentPage < pageCount - 2) pages.push('ellipsis');
    pages.push(pageCount);
    return pages;
  }

  function getCellValue(cell, type) {
    const customValue = cell?.getAttribute('data-sort-value');
    let value = customValue !== null && customValue !== undefined
      ? customValue
      : type === 'date'
        ? cell?.querySelector('time[datetime]')?.getAttribute('datetime') || cell?.textContent || ''
        : cell?.textContent || '';
    value = value.trim();

    if (!value || missingValuePattern.test(value)) return { empty: true, value: '' };
    if (type === 'number') return { empty: false, value: parseNumber(value) };
    if (type === 'date') return { empty: false, value: parseDate(value) };
    return { empty: false, value };
  }

  function parseNumber(value) {
    const parenthesized = /^\s*\(.*\)\s*$/.test(value);
    const normalized = value
      .replace(/[£€$,\s%]/g, '')
      .replace(/[()]/g, '')
      .match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i)?.[0];
    const number = Number(normalized);
    return Number.isFinite(number) ? (parenthesized ? -Math.abs(number) : number) : Number.NaN;
  }

  function parseDate(value) {
    const ukDate = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
    if (ukDate) {
      const year = Number(ukDate[3].length === 2 ? `20${ukDate[3]}` : ukDate[3]);
      const date = new Date(year, Number(ukDate[2]) - 1, Number(ukDate[1]));
      return date.getFullYear() === year
        && date.getMonth() === Number(ukDate[2]) - 1
        && date.getDate() === Number(ukDate[1])
        ? date.getTime()
        : Number.NaN;
    }

    const timestamp = Date.parse(value);
    return Number.isNaN(timestamp) ? Number.NaN : timestamp;
  }

  function compareValues(first, second, type) {
    if (first.empty || second.empty) {
      if (first.empty === second.empty) return 0;
      return first.empty ? 1 : -1;
    }

    if (type === 'number' || type === 'date') {
      const firstValid = Number.isFinite(first.value);
      const secondValid = Number.isFinite(second.value);
      if (firstValid !== secondValid) return firstValid ? -1 : 1;
      if (firstValid) return first.value - second.value;
    }

    return String(first.value).localeCompare(String(second.value), undefined, {
      numeric: true,
      sensitivity: 'base'
    });
  }

  function addResizeControls(table, headers) {
    const columns = ensureColumnGroup(table, headers.length);
    headers.forEach((header, index) => {
      if (header.dataset.resizable === 'false') return;
      const handle = document.createElement('span');
      handle.className = 'data-table-resize-handle';
      handle.setAttribute('role', 'separator');
      handle.setAttribute('aria-orientation', 'vertical');
      handle.setAttribute(
        'aria-label',
        `Resize ${header.dataset.sortLabel || header.textContent.trim()} column. Use left and right arrow keys.`
      );
      handle.setAttribute('aria-valuemin', '80');
      handle.setAttribute('aria-valuenow', String(Math.round(header.getBoundingClientRect().width)));
      handle.tabIndex = 0;
      appendIcon(handle, 'drag_indicator');
      header.append(handle);

      let startX = 0;
      let startWidth = 0;

      handle.addEventListener('pointerdown', event => {
        event.preventDefault();
        startX = event.clientX;
        startWidth = header.getBoundingClientRect().width;
        handle.setPointerCapture(event.pointerId);
      });

      handle.addEventListener('pointermove', event => {
        if (!handle.hasPointerCapture(event.pointerId)) return;
        setColumnWidth(handle, columns[index], Math.max(80, startWidth + event.clientX - startX));
      });

      handle.addEventListener('pointerup', event => {
        if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
      });

      handle.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        const change = (event.key === 'ArrowRight' ? 10 : -10) * (event.shiftKey ? 5 : 1);
        const currentWidth = header.getBoundingClientRect().width;
        setColumnWidth(handle, columns[index], Math.max(80, currentWidth + change));
      });
    });

    function setColumnWidth(handle, column, width) {
      handle.setAttribute('aria-valuenow', String(Math.round(width)));
      column.setAttribute('width', `${Math.round(width)}px`);
    }
  }

  function ensureColumnGroup(table, columnCount) {
    let columnGroup = Array.from(table.children).find(child => child.tagName === 'COLGROUP');
    if (!columnGroup) {
      columnGroup = document.createElement('colgroup');
      table.insertBefore(columnGroup, table.tHead || table.tBodies[0]);
    }

    while (columnGroup.children.length < columnCount) {
      columnGroup.append(document.createElement('col'));
    }
    return Array.from(columnGroup.children);
  }

  function appendIcon(button, iconName) {
    const icon = document.createElement('span');
    icon.className = 'material-icons-outlined';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = iconName;
    button.append(icon);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeTables, { once: true });
  } else {
    initializeTables();
  }
})();
