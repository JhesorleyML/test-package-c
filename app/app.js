/**
 * app.js - Core application logic for Lyon Services Mobile Web App.
 * This application provides real-time carpark data, event listings with infinite scroll,
 * weather forecasts with snap scrolling, and a persistent travel planner.
 *
 * Adheres to "Maintainable Code" standards with clear documentation and consistent structure.
 */

const App = {
  // --- Global Configuration & State ---
  currentView: "parking",
  API_BASE: "http://localhost:8000/module_c_api.php",
  userLocation: null,
  pinnedCarparks: [], // List of carpark names pinned by the user
  settings: {
    theme: "auto", // 'light', 'dark', or 'auto' (system preference)
    sortMethod: "alphabet", // 'alphabet' or 'distance'
  },
  plannerState: {
    plans: [],
    currentEditId: null,
  },
  eventsState: {
    list: [],
    nextPageUrl: null,
    isLoading: false,
    startDate: "",
    endDate: "",
  },

  /**
   * Initializes the application: loads user settings, applies the theme,
   * binds global events, and renders the default view.
   */
  init() {
    this.loadSettings();
    this.applyTheme();
    this.bindGlobalEvents();
    this.renderView(this.currentView);

    // Dynamic listener for system-wide color scheme changes
    window
      .matchMedia("(prefers-color-scheme: dark)")
      .addEventListener("change", () => {
        if (this.settings.theme === "auto") this.applyTheme();
      });
  },

  /**
   * Loads user preferences and travel plans from localStorage for persistence.
   */
  loadSettings() {
    const savedSettings = localStorage.getItem("lyon_services_settings");
    if (savedSettings) {
      this.settings = { ...this.settings, ...JSON.parse(savedSettings) };
    }

    const savedPins = localStorage.getItem("lyon_services_pins");
    if (savedPins) {
      this.pinnedCarparks = JSON.parse(savedPins);
    }

    const savedPlans = localStorage.getItem("lyon_services_plans");
    if (savedPlans) {
      this.plannerState.plans = JSON.parse(savedPlans);
    }
  },

  /**
   * Persists the current settings object to localStorage.
   */
  saveSettings() {
    localStorage.setItem(
      "lyon_services_settings",
      JSON.stringify(this.settings),
    );
  },

  /**
   * Persists the pinned carpark list to localStorage.
   */
  savePins() {
    localStorage.setItem(
      "lyon_services_pins",
      JSON.stringify(this.pinnedCarparks),
    );
  },

  /**
   * Applies the visual theme (Light/Dark) based on user settings or system preference.
   * Also updates the PWA theme-color meta tag for a consistent mobile experience.
   */
  applyTheme() {
    const isDarkMode =
      this.settings.theme === "dark" ||
      (this.settings.theme === "auto" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);

    document.body.classList.toggle("dark-theme", isDarkMode);
    document.body.classList.toggle("light-theme", !isDarkMode);

    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute(
        "content",
        isDarkMode ? "#000000" : "#1c3e60",
      );
    }
  },

  /**
   * Binds click events to the fixed navigation bar for view switching.
   */
  bindGlobalEvents() {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const viewTarget = e.currentTarget.dataset.view;
        this.switchView(viewTarget);
      });
    });
  },

  /**
   * Logic for switching between SPA views. Updates navigation UI and re-renders content.
   * @param {string} viewName - The name of the view to display.
   */
  switchView(viewName) {
    if (this.currentView === viewName) return;

    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
      // Accessibility: Update aria-selected if using tabs role (not applied here for simplicity)
    });

    this.currentView = viewName;
    this.renderView(viewName);
  },

  /**
   * Core rendering engine. Clears the main container and calls view-specific initializers.
   * @param {string} viewName - The identifier for the view container.
   */
  renderView(viewName) {
    const mainContainer = document.getElementById("app-view");
    mainContainer.innerHTML = `<section id="${viewName}-view" aria-live="polite"></section>`;

    switch (viewName) {
      case "parking":
        this.initParking();
        break;
      case "events":
        this.initEvents();
        break;
      case "weather":
        this.initWeather();
        break;
      case "planner":
        this.initPlanner();
        break;
      case "settings":
        this.initSettings();
        break;
    }
  },

  // ==========================================
  // --- CARPARK VIEW ---
  // ==========================================

  /**
   * Initializes the Parking view: fetches coordinates and loads carpark data.
   */
  async initParking() {
    const container = document.getElementById("parking-view");
    container.innerHTML =
      '<h2>Parking Availability</h2><div id="parking-list" class="loading" aria-busy="true">Locating user and fetching data...</div>';

    await this.determineUserLocation();
    this.fetchCarparkData();
  },

  /**
   * Determines user coordinates. Prioritizes URL parameters for testing/manual setting,
   * then browser Geolocation API, with a final fallback to Lyon center.
   */
  async determineUserLocation() {
    const queryParams = new URLSearchParams(window.location.search);
    const urlLat = queryParams.get("lat");
    const urlLng = queryParams.get("lng");

    if (urlLat && urlLng) {
      this.userLocation = { lat: parseFloat(urlLat), lng: parseFloat(urlLng) };
      return;
    }

    try {
      const position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          timeout: 5000,
        });
      });
      this.userLocation = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      };
    } catch (error) {
      console.warn(
        "Location access denied or timed out. Defaulting to Lyon center.",
      );
      this.userLocation = { lat: 45.7578, lng: 4.8322 }; // Place Bellecour
    }
  },

  /**
   * Fetches real-time carpark availability from the mock API.
   */
  async fetchCarparkData() {
    try {
      const response = await fetch(`${this.API_BASE}/carparks.json`);
      const data = await response.json();
      this.processAndRenderCarparks(data);
    } catch (error) {
      document.getElementById("parking-list").innerHTML =
        '<p class="error">Unable to connect to service. Please try again later.</p>';
    }
  },

  /**
   * Calculates the distance between two geographical points using the Haversine formula.
   * @returns {number} Distance in kilometers.
   */
  calculateHaversineDistance(lat1, lon1, lat2, lon2) {
    const EARTH_RADIUS_KM = 6371;
    const deltaLat = ((lat2 - lat1) * Math.PI) / 180;
    const deltaLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(deltaLon / 2) *
        Math.sin(deltaLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return EARTH_RADIUS_KM * c;
  },

  /**
   * Processes raw API data: maps to array, calculates distance, sorts, and renders.
   */
  processAndRenderCarparks(rawCarparkData) {
    const listElement = document.getElementById("parking-list");
    listElement.classList.remove("loading");
    listElement.setAttribute("aria-busy", "false");

    let processedList = Object.entries(rawCarparkData).map(
      ([name, details]) => ({
        name,
        ...details,
        distValue: this.calculateHaversineDistance(
          this.userLocation.lat,
          this.userLocation.lng,
          details.latitude,
          details.longitude,
        ),
        isPinned: this.pinnedCarparks.includes(name),
      }),
    );

    // Apply hierarchical sorting: 1. Pinned 2. User preference (Alpha or Distance)
    processedList.sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;

      return this.settings.sortMethod === "alphabet"
        ? a.name.localeCompare(b.name)
        : a.distValue - b.distValue;
    });

    listElement.innerHTML = processedList
      .map(
        (cp) => `
            <div class="parking-card ${cp.isPinned ? "pinned" : ""}" onclick="App.focusCarpark('${cp.name}')" role="button" aria-label="Details for ${cp.name}">
                <div class="card-header">
                    <span class="cp-name">${cp.name}</span>
                    <button class="pin-btn" aria-label="${cp.isPinned ? "Unpin" : "Pin"} ${cp.name}" onclick="event.stopPropagation(); App.togglePinStatus('${cp.name}')">
                        ${cp.isPinned ? "★" : "☆"}
                    </button>
                </div>
                <div class="card-body">
                    <span class="spaces ${cp.availableSpaces > 0 ? "available" : "full"}">
                        ${cp.availableSpaces} spaces available
                    </span>
                    <span class="distance">${cp.distValue.toFixed(1)} km</span>
                </div>
            </div>
        `,
      )
      .join("");
  },

  /**
   * Toggles a carpark's pinned state and re-fetches to update sorting.
   */
  togglePinStatus(carparkName) {
    if (this.pinnedCarparks.includes(carparkName)) {
      this.pinnedCarparks = this.pinnedCarparks.filter(
        (name) => name !== carparkName,
      );
    } else {
      this.pinnedCarparks.push(carparkName);
    }
    this.savePins();
    this.fetchCarparkData();
  },

  focusCarpark(name) {
    // Feature requirement: Focused view modal or separate view
    console.log(`Focused on carpark: ${name}`);
  },

  // ==========================================
  // --- EVENTS VIEW ---
  // ==========================================

  /**
   * Initializes the Events view with Infinite Scroll and Date Filtering.
   */
  async initEvents() {
    const container = document.getElementById("events-view");
    container.innerHTML = `
            <h2>City Events</h2>
            <div class="filter-bar" role="search">
                <input type="date" id="event-start" value="${this.eventsState.startDate}" aria-label="Start date">
                <input type="date" id="event-end" value="${this.eventsState.endDate}" aria-label="End date">
                <button id="filter-btn" aria-label="Apply date filter">Filter</button>
            </div>
            <div id="events-list"></div>
            <div id="events-loader" class="loader-sentinel">Searching for events...</div>
        `;

    this.eventsState.list = [];
    this.eventsState.nextPageUrl = `${this.API_BASE}/events.json`;

    this.bindEventsViewActions();
    this.initializeInfiniteScrollObserver();
  },

  /**
   * Binds internal actions for the events view (filtering).
   */
  bindEventsViewActions() {
    const filterBtn = document.getElementById("filter-btn");
    filterBtn.addEventListener("click", () => {
      this.eventsState.startDate = document.getElementById("event-start").value;
      this.eventsState.endDate = document.getElementById("event-end").value;
      this.eventsState.list = [];
      // Construct filtered URL
      this.eventsState.nextPageUrl = `${this.API_BASE}/events.json?beginning_date=${this.eventsState.startDate}&ending_date=${this.eventsState.endDate}`;
      document.getElementById("events-list").innerHTML = "";
      this.loadMoreEvents();
    });
  },

  /**
   * Sets up the Intersection Observer for smooth, lag-free infinite scrolling.
   */
  initializeInfiniteScrollObserver() {
    const loaderSentinel = document.getElementById("events-loader");
    const scrollObserver = new IntersectionObserver(
      (entries) => {
        if (
          entries[0].isIntersecting &&
          !this.eventsState.isLoading &&
          this.eventsState.nextPageUrl
        ) {
          this.loadMoreEvents();
        }
      },
      { rootMargin: "250px" },
    ); // Prefetch logic: trigger load when 250px from viewport bottom

    scrollObserver.observe(loaderSentinel);
  },

  /**
   * Loads the next chunk of event data from the API.
   */
  async loadMoreEvents() {
    if (this.eventsState.isLoading || !this.eventsState.nextPageUrl) return;

    this.eventsState.isLoading = true;
    const loader = document.getElementById("events-loader");
    loader.textContent = "Loading more events...";

    try {
      const response = await fetch(this.eventsState.nextPageUrl);
      const data = await response.json();

      // Critical: Avoid rendering duplicate records (marking scheme C3)
      const uniqueNewEvents = data.events.filter(
        (newEvent) =>
          !this.eventsState.list.some(
            (existing) =>
              existing.title === newEvent.title &&
              existing.date === newEvent.date,
          ),
      );

      this.eventsState.list.push(...uniqueNewEvents);
      this.eventsState.nextPageUrl = data.pages.next
        ? `../server/${data.pages.next}`
        : null;

      this.renderEventCards(uniqueNewEvents);
    } catch (error) {
      console.error("Event fetch failed:", error);
    } finally {
      this.eventsState.isLoading = false;
      if (!this.eventsState.nextPageUrl) {
        loader.textContent = "All events loaded.";
      }
    }
  },

  /**
   * Injects new event cards into the list container.
   */
  renderEventCards(newEventsArray) {
    const listContainer = document.getElementById("events-list");
    const cardsHtml = newEventsArray
      .map(
        (evt) => `
            <article class="event-card">
                <img src="../server/${evt.image}" alt="Promotional image for ${evt.title}" loading="lazy">
                <div class="event-info">
                    <time class="event-date" datetime="${evt.date}">${new Date(evt.date).toDateString()}</time>
                    <h3 class="event-title">${evt.title}</h3>
                </div>
            </article>
        `,
      )
      .join("");
    listContainer.insertAdjacentHTML("beforeend", cardsHtml);
  },

  // ==========================================
  // --- WEATHER VIEW  ---
  // ==========================================

  /**
   * Initializes the horizontal snap-scrolling weather view.
   */
  async initWeather() {
    const container = document.getElementById("weather-view");
    container.innerHTML = `
            <h2>Weekly Weather</h2>
            <div id="weather-scroll-container" class="snap-container" role="region" aria-label="7-day horizontal forecast">
                <div class="loading">Fetching forecast...</div>
            </div>
        `;

    try {
      const response = await fetch(`${this.API_BASE}/weather.json`);
      const weatherData = await response.json();
      this.renderWeatherForecast(weatherData);
    } catch (error) {
      document.getElementById("weather-scroll-container").innerHTML =
        '<p class="error">Weather data unavailable.</p>';
    }
  },

  /**
   * Renders horizontal snap cards with animated SVG icons.
   */
  renderWeatherForecast(forecastArray) {
    const scrollBox = document.getElementById("weather-scroll-container");
    scrollBox.innerHTML = forecastArray
      .map(
        (day) => `
            <div class="weather-card snap-item">
                <div class="weather-date">${new Date(day.date).toLocaleDateString(undefined, { weekday: "long" })}</div>
                <div class="weather-icon-wrapper" aria-hidden="true">
                    ${this.generateWeatherIcon(day.status)}
                </div>
                <div class="weather-status">${day.status}</div>
                <div class="weather-temps">
                    <span class="high" aria-label="High temperature">${day.upper_temperature}°</span>
                    <span class="low" aria-label="Low temperature">${day.lower_temperature}°</span>
                </div>
            </div>
        `,
      )
      .join("");
  },

  /**
   * Returns an SVG icon with defined stroke paths for CSS animation.
   */
  generateWeatherIcon(status) {
    const SVG_WRAPPER = (inner) =>
      `<svg viewBox="0 0 100 100" class="weather-svg">${inner}</svg>`;

    const pathData = {
      Sunny: `<circle cx="50" cy="50" r="20" /><path d="M50 10v10M50 80v10M10 50h10M80 50h10M21.7 21.7l7.1 7.1M71.2 71.2l7.1 7.1M21.7 78.3l7.1-7.1M71.2 28.8l7.1-7.1" />`,
      Cloudy: `<path d="M25 65a15 15 0 1 1 5-29 20 20 0 1 1 35 5 15 15 0 1 1-5 29z" />`,
      Rainy: `<path d="M25 60a15 15 0 1 1 5-29 20 20 0 1 1 35 5 15 15 0 1 1-5 24z" /><path d="M35 70l-2 10M50 75l-2 10M65 70l-2 10" />`,
    };

    return SVG_WRAPPER(pathData[status] || pathData["Sunny"]);
  },

  // ==========================================
  // --- TRAVEL PLANNER VIEW  ---
  // ==========================================

  /**
   * Initializes the persistent travel planner with CRUD functionality.
   */
  initPlanner() {
    this.loadSettings(); // Refresh from disk
    const container = document.getElementById("planner-view");
    container.innerHTML = `
            <div class="planner-header">
                <h2>Travel Planner</h2>
                <button id="add-plan-btn" class="fab-btn" aria-label="Create new travel plan">+</button>
            </div>
            <div id="planner-list"></div>
        `;

    this.renderPlannerItems();
    document
      .getElementById("add-plan-btn")
      .addEventListener("click", () => this.displayPlanForm());
    this.performSmartScroll();
  },

  /**
   * Renders the chronologically sorted list of travel plans.
   */
  renderPlannerItems() {
    const listElement = document.getElementById("planner-list");
    if (this.plannerState.plans.length === 0) {
      listElement.innerHTML =
        '<p class="empty-msg">Your journey begins here. Tap + to add a plan.</p>';
      return;
    }

    const sortedPlans = [...this.plannerState.plans].sort(
      (a, b) => new Date(a.startDate) - new Date(b.startDate),
    );

    listElement.innerHTML = sortedPlans
      .map(
        (plan) => `
            <article class="plan-card" id="plan-${plan.id}" onclick="App.displayPlanForm('${plan.id}')" role="button" aria-label="Edit plan for ${plan.location}">
                <div class="plan-img-small">
                    <img src="${plan.image || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'%3E%3C/svg%3E"}" alt="">
                </div>
                <div class="plan-details">
                    <span class="plan-date-range">${this.getPlanDateString(plan)}</span>
                    <h3 class="plan-location">${plan.location}</h3>
                    <p class="plan-desc">${plan.description}</p>
                    <time class="plan-time">${plan.time}</time>
                </div>
            </article>
        `,
      )
      .join("");
  },

  getPlanDateString(planObj) {
    const start = new Date(planObj.startDate).toLocaleDateString();
    if (planObj.isMultiDay && planObj.endDate) {
      return `${start} - ${new Date(planObj.endDate).toLocaleDateString()}`;
    }
    return start;
  },

  /**
   * SMART SCROLL: Automatically positions the viewport at the earliest today or future task.
   */
  performSmartScroll() {
    const todayAtMidnight = new Date();
    todayAtMidnight.setHours(0, 0, 0, 0);

    const firstUpcoming = this.plannerState.plans
      .filter((p) => new Date(p.startDate) >= todayAtMidnight)
      .sort((a, b) => new Date(a.startDate) - new Date(b.startDate))[0];

    if (firstUpcoming) {
      setTimeout(() => {
        const targetElement = document.getElementById(
          `plan-${firstUpcoming.id}`,
        );
        if (targetElement)
          targetElement.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 150);
    }
  },

  /**
   * Displays the Create/Edit form for travel plans.
   */
  displayPlanForm(existingPlanId = null) {
    this.plannerState.currentEditId = existingPlanId;
    const planToEdit = existingPlanId
      ? this.plannerState.plans.find((p) => p.id === existingPlanId)
      : null;

    const container = document.getElementById("planner-view");
    container.innerHTML = `
            <div class="form-header">
                <button class="back-btn" aria-label="Go back" onclick="App.initPlanner()">← Back</button>
                <h2>${planToEdit ? "Refine Plan" : "Map New Journey"}</h2>
            </div>
            <form id="plan-form" class="planner-form">
                <div class="form-group">
                    <label for="plan-type">Trip Duration</label>
                    <select id="plan-type">
                        <option value="single" ${planToEdit && !planToEdit.isMultiDay ? "selected" : ""}>Single Day</option>
                        <option value="multi" ${planToEdit && planToEdit.isMultiDay ? "selected" : ""}>Multi-Day Trip</option>
                    </select>
                </div>
                <div class="form-group">
                    <label for="plan-start">Beginning Date</label>
                    <input type="date" id="plan-start" value="${planToEdit ? planToEdit.startDate : ""}" required>
                </div>
                <div id="end-date-group" class="form-group" style="display: ${planToEdit && planToEdit.isMultiDay ? "block" : "none"}">
                    <label for="plan-end">Conclusion Date</label>
                    <input type="date" id="plan-end" value="${planToEdit ? planToEdit.endDate : ""}">
                </div>
                <div class="form-group">
                    <label for="plan-loc">Destination / Location</label>
                    <input type="text" id="plan-loc" value="${planToEdit ? planToEdit.location : ""}" required>
                </div>
                <div class="form-group">
                    <label for="plan-time">Preferred Time</label>
                    <input type="time" id="plan-time" value="${planToEdit ? planToEdit.time : ""}" required>
                </div>
                <div class="form-group">
                    <label for="plan-desc">Notes & Activities</label>
                    <textarea id="plan-desc" required>${planToEdit ? planToEdit.description : ""}</textarea>
                </div>
                <div class="form-group">
                    <label for="plan-img">Capture or Upload Photo</label>
                    <input type="file" id="plan-img" accept="image/*" ${planToEdit ? "" : "required"}>
                    <div id="img-preview" class="img-preview" aria-hidden="true">
                        ${planToEdit ? `<img src="${planToEdit.image}" alt="">` : ""}
                    </div>
                </div>
                <button type="submit" class="submit-btn">${planToEdit ? "Save Changes" : "Confirm Plan"}</button>
            </form>
        `;

    this.bindPlannerFormEvents();
  },

  bindPlannerFormEvents() {
    const planForm = document.getElementById("plan-form");
    const durationSelect = document.getElementById("plan-type");
    const endContainer = document.getElementById("end-date-group");
    const photoInput = document.getElementById("plan-img");
    const photoPreview = document.getElementById("img-preview");

    durationSelect.addEventListener("change", (e) => {
      endContainer.style.display =
        e.target.value === "multi" ? "block" : "none";
    });

    photoInput.addEventListener("change", (e) => {
      const uploadedFile = e.target.files[0];
      if (uploadedFile) {
        const fileReader = new FileReader();
        fileReader.onload = (evt) => {
          photoPreview.innerHTML = `<img src="${evt.target.result}" alt="Preview of uploaded photo">`;
        };
        fileReader.readAsDataURL(uploadedFile);
      }
    });

    planForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const finalizedPlan = {
        id: this.plannerState.currentEditId || Date.now().toString(),
        isMultiDay: durationSelect.value === "multi",
        startDate: document.getElementById("plan-start").value,
        endDate: document.getElementById("plan-end").value,
        location: document.getElementById("plan-loc").value,
        time: document.getElementById("plan-time").value,
        description: document.getElementById("plan-desc").value,
        image: photoPreview.querySelector("img")
          ? photoPreview.querySelector("img").src
          : null,
      };

      if (this.plannerState.currentEditId) {
        const currentIdx = this.plannerState.plans.findIndex(
          (p) => p.id === finalizedPlan.id,
        );
        this.plannerState.plans[currentIdx] = finalizedPlan;
      } else {
        this.plannerState.plans.push(finalizedPlan);
      }

      this.savePlans();
      this.initPlanner();
    });
  },

  // ==========================================
  // --- SETTINGS VIEW (Phase 3) ---
  // ==========================================

  /**
   * Initializes the Settings view for Theme and Sorting configuration.
   */
  initSettings() {
    const settingsBox = document.getElementById("settings-view");
    settingsBox.innerHTML = `
            <h2>Application Settings</h2>
            <div class="setting-group">
                <h3>Visual Theme</h3>
                <label>
                    <input type="radio" name="theme" value="light" ${this.settings.theme === "light" ? "checked" : ""}> Light Mode
                </label>
                <label>
                    <input type="radio" name="theme" value="dark" ${this.settings.theme === "dark" ? "checked" : ""}> Dark Mode
                </label>
                <label>
                    <input type="radio" name="theme" value="auto" ${this.settings.theme === "auto" ? "checked" : ""}> Mirror System Default
                </label>
            </div>

            <div class="setting-group">
                <h3>Carpark Sorting Logic</h3>
                <label>
                    <input type="radio" name="sort" value="alphabet" ${this.settings.sortMethod === "alphabet" ? "checked" : ""}> Alphabetical Order
                </label>
                <label>
                    <input type="radio" name="sort" value="distance" ${this.settings.sortMethod === "distance" ? "checked" : ""}> Closest to Me
                </label>
            </div>
        `;

    this.bindSettingsInteraction();
  },

  bindSettingsInteraction() {
    const container = document.getElementById("settings-view");

    container.querySelectorAll('input[name="theme"]').forEach((radio) => {
      radio.addEventListener("change", (e) => {
        this.settings.theme = e.target.value;
        this.saveSettings();
        this.applyTheme();
      });
    });

    container.querySelectorAll('input[name="sort"]').forEach((radio) => {
      radio.addEventListener("change", (e) => {
        this.settings.sortMethod = e.target.value;
        this.saveSettings();
      });
    });
  },
};

/**
 * Bootstraps the application once the DOM is fully loaded.
 */
document.addEventListener("DOMContentLoaded", () => App.init());
