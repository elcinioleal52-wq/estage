let openSearchableSelect = null;
let nextListId = 0;

document.addEventListener("pointerdown", (event) => {
  if (
    openSearchableSelect &&
    !openSearchableSelect.wrapper.contains(event.target)
  ) {
    openSearchableSelect.close();
  }
});

export class SearchableSelect {
  constructor(select, { remoteSearch = null } = {}) {
    if (!select || select.dataset.searchableSelect === "true") return;
    this.select = select;
    this.remoteSearch = remoteSearch;
    this.options = [];
    this.baseOptions = [];
    this.highlightedIndex = -1;
    this.isOpen = false;
    this.isLoading = false;
    this.remoteError = null;
    this.remoteTotal = null;
    this.searchSequence = 0;
    this.searchTimer = null;
    this.required = select.required;
    this.normalize = (value) => String(value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("pt-AO");

    select.dataset.searchableSelect = "true";
    select.__searchableSelect = this;
    this.wrapper = document.createElement("div");
    this.wrapper.className = "searchable-select";
    this.input = document.createElement("input");
    this.input.type = "search";
    this.input.className = "searchable-select-input";
    this.input.autocomplete = "off";
    this.input.id = `${select.id || "searchable-select"}-search`;
    this.input.setAttribute("role", "combobox");
    this.input.setAttribute("aria-expanded", "false");
    this.input.setAttribute("aria-autocomplete", "list");
    this.input.required = this.required;
    this.list = document.createElement("div");
    this.list.id = `searchable-select-list-${++nextListId}`;
    this.input.setAttribute("aria-controls", this.list.id);
    this.list.className = "searchable-select-list";
    this.list.setAttribute("role", "listbox");
    this.wrapper.append(this.input, this.list);
    select.insertAdjacentElement("afterend", this.wrapper);
    select.classList.add("searchable-native-select");
    select.setAttribute("tabindex", "-1");
    select.required = false;

    const associatedLabel = select.labels?.[0];
    if (associatedLabel?.htmlFor === select.id) {
      associatedLabel.htmlFor = this.input.id;
    }
    this.input.setAttribute(
      "aria-label",
      associatedLabel?.querySelector("span")?.textContent.trim() ||
        associatedLabel?.textContent.trim() ||
        select.getAttribute("aria-label") ||
        "Pesquisar opções",
    );
    if (associatedLabel && associatedLabel.htmlFor !== this.input.id) {
      associatedLabel.addEventListener("click", (event) => {
        if (event.target === this.input || this.wrapper.contains(event.target)) return;
        event.preventDefault();
        this.input.focus();
      });
    }

    this.input.addEventListener("input", () => {
      const selected = this.options.find(
        (option) => option.value === this.select.value,
      );
      if (!selected || selected.label !== this.input.value) {
        if (this.select.value) {
          this.select.value = "";
          this.select.dispatchEvent(new Event("change", { bubbles: true }));
        }
        this.input.setCustomValidity(
          this.input.value ? "Selecione uma opção da lista." : "",
        );
      } else {
        this.input.setCustomValidity("");
      }
      this.open();
      const query = this.input.value.trim();
      if (this.remoteSearch && query) {
        this.scheduleRemoteSearch(query);
      } else {
        this.cancelRemoteSearch();
        if (this.remoteSearch) this.restoreBaseOptions();
      }
    });
    this.input.addEventListener("focus", () => this.open());
    this.input.addEventListener("keydown", (event) => this.handleKeydown(event));
    select.form?.addEventListener("reset", () => {
      queueMicrotask(() => this.refresh());
    });
    this.refresh();
  }

  refresh({ preserveBase = false, preserveInput = false } = {}) {
    const inputValue = this.input.value;
    this.options = [...this.select.options]
      .filter((option) => option.value)
      .map((option) => ({
        value: option.value,
        label: option.textContent.trim(),
        disabled: option.disabled,
      }));
    if (!preserveBase) {
      this.baseOptions = [...this.select.options].map((option) =>
        option.cloneNode(true),
      );
    }
    const selected = this.options.find(
      (option) => option.value === this.select.value,
    );
    this.input.value = preserveInput ? inputValue : selected?.label ?? "";
    this.input.placeholder = this.select.options[0]?.textContent || "Selecione...";
    this.input.disabled = this.select.disabled;
    this.input.setCustomValidity("");
    this.render();
    if (this.isOpen) this.positionList();
  }

  open() {
    if (this.input.disabled) return;
    if (openSearchableSelect && openSearchableSelect !== this) {
      openSearchableSelect.close();
    }
    openSearchableSelect = this;
    this.isOpen = true;
    this.input.setAttribute("aria-expanded", "true");
    this.list.classList.add("visible");
    this.highlightedIndex = -1;
    this.render();
    this.positionList();
  }

  close() {
    this.isOpen = false;
    this.input.setAttribute("aria-expanded", "false");
    this.input.removeAttribute("aria-activedescendant");
    this.list.classList.remove("visible");
    this.list.classList.remove("opens-up");
    this.list.style.maxHeight = "";
    if (openSearchableSelect === this) openSearchableSelect = null;
  }

  cancelRemoteSearch() {
    clearTimeout(this.searchTimer);
    this.searchTimer = null;
    this.searchSequence += 1;
    this.isLoading = false;
    this.remoteError = null;
    this.remoteTotal = null;
  }

  scheduleRemoteSearch(query, immediate = false) {
    if (!this.remoteSearch) return;
    clearTimeout(this.searchTimer);
    this.searchTimer = null;
    const sequence = ++this.searchSequence;
    this.isLoading = true;
    this.remoteError = null;
    this.remoteTotal = null;
    this.render();
    if (this.isOpen) this.positionList();

    const search = async () => {
      this.searchTimer = null;
      try {
        const result = await this.remoteSearch(query);
        if (sequence !== this.searchSequence) return;
        this.replaceRemoteOptions(result.options, query);
        this.remoteTotal = result.total;
      } catch (error) {
        if (sequence !== this.searchSequence) return;
        this.remoteError = error;
      } finally {
        if (sequence === this.searchSequence) {
          this.isLoading = false;
          this.render();
          if (this.isOpen) this.positionList();
        }
      }
    };

    if (immediate) {
      void search();
    } else {
      this.searchTimer = setTimeout(() => void search(), 250);
    }
  }

  replaceRemoteOptions(options, query) {
    const currentValue = this.select.value;
    const currentOption = [...this.select.options].find(
      (option) => option.value === currentValue,
    );
    const placeholder = this.baseOptions[0]?.cloneNode(true);
    const byValue = new Map(options.map((option) => [option.value, option]));
    if (currentValue && currentOption && !byValue.has(currentValue)) {
      byValue.set(currentValue, {
        value: currentOption.value,
        label: currentOption.textContent.trim(),
        disabled: currentOption.disabled,
      });
    }

    const renderedOptions = [...byValue.values()].map(({ value, label, disabled }) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      option.disabled = Boolean(disabled);
      return option;
    });
    this.select.replaceChildren(
      ...(placeholder ? [placeholder, ...renderedOptions] : renderedOptions),
    );
    this.select.value = currentValue;
    this.input.value = query;
    this.refresh({ preserveBase: true, preserveInput: true });
  }

  restoreBaseOptions() {
    if (this.baseOptions.length === 0) return;
    const inputValue = this.input.value;
    const selectedValue = this.select.value;
    this.select.replaceChildren(
      ...this.baseOptions.map((option) => option.cloneNode(true)),
    );
    this.select.value = selectedValue;
    this.input.value = inputValue;
    this.refresh({ preserveBase: true, preserveInput: true });
  }

  positionList() {
    this.list.classList.remove("opens-up");
    this.list.style.maxHeight = "";

    const inputRect = this.input.getBoundingClientRect();
    const dialog = this.wrapper.closest("dialog");
    const dialogRect = dialog?.getBoundingClientRect();
    const visibleTop = dialog
      ? dialogRect.top + dialog.clientTop
      : 0;
    const visibleBottom = dialog
      ? visibleTop + dialog.clientHeight
      : window.innerHeight;
    const maxHeight =
      Number.parseFloat(getComputedStyle(this.list).maxHeight) || 220;
    const desiredHeight = Math.min(this.list.scrollHeight, maxHeight);
    const spaceBelow = Math.max(0, visibleBottom - inputRect.bottom - 4);
    const spaceAbove = Math.max(0, inputRect.top - visibleTop - 4);
    const opensUp =
      spaceBelow < desiredHeight && spaceAbove > spaceBelow;

    if (opensUp) this.list.classList.add("opens-up");
    const availableSpace = opensUp ? spaceAbove : spaceBelow;
    if (availableSpace < desiredHeight) {
      this.list.style.maxHeight = `${availableSpace}px`;
    }
  }

  clear() {
    this.select.value = "";
    this.select.dispatchEvent(new Event("change", { bubbles: true }));
    this.input.value = "";
    this.input.setCustomValidity("");
    if (this.remoteSearch) {
      this.cancelRemoteSearch();
      this.restoreBaseOptions();
    } else {
      this.refresh();
    }
  }

  render() {
    this.list.replaceChildren();
    this.input.setAttribute("aria-busy", String(this.isLoading));

    if (this.isLoading) {
      this.renderStatus("A pesquisar opções…");
      return;
    }
    if (this.remoteError) {
      this.renderError();
      return;
    }

    const query = this.normalize(this.input.value);
    const selectedValue = this.select.value;
    const matches = this.options.filter((option) =>
      !option.disabled &&
      (!query || this.normalize(option.label).includes(query)),
    );

    if (matches.length === 0) {
      const empty = document.createElement("div");
      empty.className = "searchable-select-empty";
      empty.setAttribute("role", "option");
      empty.setAttribute("aria-disabled", "true");
      empty.textContent = "Nenhum resultado encontrado";
      this.list.append(empty);
      this.highlightedIndex = -1;
      this.input.removeAttribute("aria-activedescendant");
      return;
    }

    matches.forEach((option, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "searchable-select-option";
      button.id = `${this.list.id}-option-${index}`;
      if (selectedValue === option.value) button.classList.add("selected");
      if (this.highlightedIndex === index) {
        button.classList.add("highlighted");
        this.input.setAttribute("aria-activedescendant", button.id);
      }
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(selectedValue === option.value));
      button.dataset.value = option.value;
      button.textContent = option.label;
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => this.selectValue(option.value));
      this.list.append(button);
    });

    if (this.remoteTotal > matches.length) {
      const status = document.createElement("div");
      status.className = "searchable-select-empty";
      status.setAttribute("role", "status");
      status.textContent =
        `A mostrar ${matches.length} de ${this.remoteTotal} resultados. Refine a pesquisa.`;
      this.list.append(status);
    }
  }

  renderStatus(message) {
    const status = document.createElement("div");
    status.className = "searchable-select-empty";
    status.setAttribute("role", "option");
    status.setAttribute("aria-disabled", "true");
    status.textContent = message;
    this.list.append(status);
    this.highlightedIndex = -1;
    this.input.removeAttribute("aria-activedescendant");
  }

  renderError() {
    const error = document.createElement("div");
    error.className = "searchable-select-empty";
    error.setAttribute("role", "option");
    error.setAttribute("aria-disabled", "true");
    const message = document.createElement("span");
    message.textContent =
      this.remoteError?.message || "Não foi possível carregar resultados.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "searchable-select-retry";
    retry.textContent = "Tentar novamente";
    retry.addEventListener("mousedown", (event) => event.preventDefault());
    retry.addEventListener("click", () =>
      this.scheduleRemoteSearch(this.input.value.trim(), true),
    );
    error.append(message, document.createTextNode(" "), retry);
    this.list.append(error);
    this.highlightedIndex = -1;
    this.input.removeAttribute("aria-activedescendant");
  }

  selectValue(value) {
    const option = this.options.find((item) => item.value === value);
    if (!option || option.disabled) return;
    this.select.value = value;
    this.select.dispatchEvent(new Event("change", { bubbles: true }));
    this.input.value = option.label;
    this.input.setCustomValidity("");
    this.close();
  }

  handleKeydown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      this.close();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!this.isOpen) this.open();
      const available = [...this.list.querySelectorAll("[data-value]")];
      if (available.length === 0) return;
      const direction = event.key === "ArrowDown" ? 1 : -1;
      this.highlightedIndex = this.highlightedIndex < 0
        ? (direction === 1 ? 0 : available.length - 1)
        : (this.highlightedIndex + direction + available.length) % available.length;
      this.render();
      const highlighted = this.list.querySelectorAll("[data-value]")[
        this.highlightedIndex
      ];
      if (highlighted) {
        this.input.setAttribute("aria-activedescendant", highlighted.id);
        highlighted.scrollIntoView({ block: "nearest" });
      }
      return;
    }
    if (event.key === "Enter" && this.isOpen) {
      const available = [...this.list.querySelectorAll("[data-value]")];
      if (available.length > 0) {
        event.preventDefault();
        const button = available[Math.max(this.highlightedIndex, 0)];
        if (button) this.selectValue(button.dataset.value);
      }
    }
  }
}
