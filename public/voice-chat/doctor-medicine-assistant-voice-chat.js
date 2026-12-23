
/* =========================================================
   BIZSUITE AI VOICE CHAT
   Widget loader, text chat, microphone and audio playback
========================================================= */

(() => {
    "use strict";

    const currentScript = document.currentScript;
    const currentScriptUrl = currentScript?.src;
    let suppliedWidgetConfig = {};
    try {
        suppliedWidgetConfig = JSON.parse(
            currentScript?.dataset.widgetConfig ?? "{}"
        );
    } catch (error) {
        console.error("BizSuite: Invalid AI Assistant widget configuration.", error);
        return;
    }

    if (
        !suppliedWidgetConfig ||
        typeof suppliedWidgetConfig !== "object" ||
        Array.isArray(suppliedWidgetConfig)
    ) {
        console.error("BizSuite: AI Assistant widget configuration must be an object.");
        return;
    }

    const launcherPositions = new Set([
        "bottom-right",
        "bottom-left",
        "top-right",
        "top-left",
        "center-right",
        "center-left"
    ]);
    
    //const CONFIG = {
    //    API_BASE_URL: "https://localhost:7115",
    //    PUBLIC_WIDGET_KEY: "demo_0EAD48E3D7964A5F984497E5A80120FF",

    //    TICKET_TIMEOUT: 15000,
    //    SETUP_TIMEOUT: 25000,

    //    RECONNECT_DELAY: 3000,
    //    MAX_RECONNECT_ATTEMPTS: 8,

    //    VISITOR_KEY: "bizsuite_voice_visitor",
    //    THEME_KEY: "bizsuite_voice_theme"
    //};


    const CONFIG = {
        API_BASE_URL: (currentScript?.dataset.apiBaseUrl || window.location.origin)
            .replace(/\/+$/, ""),
        AUTO_CONNECT: currentScript?.dataset.autoConnect !== "false",
        WIDGET: {
            tenantId: typeof suppliedWidgetConfig.tenantId === "string"
                ? suppliedWidgetConfig.tenantId
                : "",
            tenantName: typeof suppliedWidgetConfig.tenantName === "string"
                ? suppliedWidgetConfig.tenantName.trim()
                : "",
            previewOnly: suppliedWidgetConfig.previewOnly === true,
            assistantName: typeof suppliedWidgetConfig.assistantName === "string"
                ? suppliedWidgetConfig.assistantName
                : "BizSuite AI",
            greeting: typeof suppliedWidgetConfig.greeting === "string"
                ? suppliedWidgetConfig.greeting
                : "How can I help you?",
            chatTabLabel: typeof suppliedWidgetConfig.chatTabLabel === "string"
                ? suppliedWidgetConfig.chatTabLabel
                : "Chat",
            bookingTabLabel: typeof suppliedWidgetConfig.bookingTabLabel === "string"
                ? suppliedWidgetConfig.bookingTabLabel
                : "Booking",
            labBookingTabLabel: typeof suppliedWidgetConfig.labBookingTabLabel === "string"
                ? suppliedWidgetConfig.labBookingTabLabel
                : "Book Lab Test",
            doctorMedicineAssistant: suppliedWidgetConfig.doctorMedicineAssistant === true,
            poweredByName: typeof suppliedWidgetConfig.poweredByName === "string"
                && suppliedWidgetConfig.poweredByName.trim()
                ? suppliedWidgetConfig.poweredByName.trim()
                : "BizSuite",
            accentColor: typeof suppliedWidgetConfig.accentColor === "string"
                ? suppliedWidgetConfig.accentColor
                : "#991B1B",
            widgetWidth: Number.isInteger(suppliedWidgetConfig.widgetWidth)
                && suppliedWidgetConfig.widgetWidth >= 320
                && suppliedWidgetConfig.widgetWidth <= 720
                ? suppliedWidgetConfig.widgetWidth
                : 450,
            widgetHeight: Number.isInteger(suppliedWidgetConfig.widgetHeight)
                && suppliedWidgetConfig.widgetHeight >= 400
                && suppliedWidgetConfig.widgetHeight <= 900
                ? suppliedWidgetConfig.widgetHeight
                : 720,
            launcherPosition: launcherPositions.has(suppliedWidgetConfig.launcherPosition)
                ? suppliedWidgetConfig.launcherPosition
                : "bottom-right",
            enableTextChat: suppliedWidgetConfig.enableTextChat !== false,
            enableVoiceChat: suppliedWidgetConfig.enableVoiceChat !== false,
            enableBooking: suppliedWidgetConfig.enableBooking === true,
            enableLabBooking: typeof suppliedWidgetConfig.enableLabBooking === "boolean"
                ? suppliedWidgetConfig.enableLabBooking
                : suppliedWidgetConfig.enableBooking === true
        },

        TICKET_TIMEOUT: 15000,
        SETUP_TIMEOUT: 25000,

        RECONNECT_DELAY: 3000,
        MAX_RECONNECT_ATTEMPTS: 8,

        THEME_KEY: "bizsuite_doctor_voice_theme"
    };

    if (!currentScriptUrl) {
        console.error("BizSuite: Unable to determine voice-chat.js location.");
        return;
    }

    const widgetHtmlUrl = new URL(
        currentScript?.dataset.widgetHtmlUrl || "./voice-chat.html",
        currentScriptUrl
    );

    let root = null;
    let socket = null;
    let cardViewportResizeHandler = null;

    let isConnected = false;
    let isSetupReady = false;
    let isConnecting = false;
    let isDestroyed = false;

    let connectionPromise = null;
    let reconnectTimer = null;
    let reconnectAttempts = 0;
    let connectionGeneration = 0;
    let bookingLoadGeneration = 0;
    let clinicToday = "";
    let currentBookingBranchName = "";
    let currentBookingDoctors = [];
    let currentBookingSlots = [];
    let selectedBookingDoctorId = "";
    let activeModality = CONFIG.WIDGET.enableTextChat ? "text" : "voice";
    let selectedBookingSlotStart = "";
    let pendingBooking = null;
    let bookingConfirmationState = null;
    let labCatalog = null;
    let pendingLabOrder = null;
    let pendingLabRows = [];
    let labSaving = false;

    let currentAssistantMessage = null;
    let currentAssistantContent = null;

    let currentUserMessage = null;
    let currentUserContent = null;
    let doctorPromptSuggestions = null;
    let doctorPromptSuggestionsList = null;
    let doctorPromptSuggestionsToggle = null;

    let responseHasStarted = false;
    let isClearingConversation = false;
    let clearingSocket = null;

    /* =====================================================
       MICROPHONE + AUDIO STATE
    ===================================================== */

    let microphoneActive = false;
    let microphoneStarting = false;
    let microphoneStartGeneration = 0;

    let microphoneStream = null;
    let captureContext = null;
    let microphoneSource = null;
    let microphoneProcessor = null;

    let playbackContext = null;
    let nextPlaybackTime = 0;
    let activeAudioSources = new Set();

    /* =====================================================
       UTILITIES
    ===================================================== */

    function log(message, type = "info") {
        console.log(`[BizSuite Voice Chat] ${message}`);

        const logBox = $("logBox");

        if (!logBox) return;

        const line = document.createElement("div");

        line.className = `bizsuite-voice-chat-log-${type}`;
        line.textContent =
            `[${new Date().toLocaleTimeString()}] ${message}`;

        logBox.appendChild(line);
        logBox.scrollTop = logBox.scrollHeight;
    }

    function $(id) {
        return root?.querySelector(`#${id}`) || null;
    }

    function setStatus(message, state = "offline") {
        const status = $("statusLine");
        const indicator = $("connectionIndicator");
        const conversationState = $("conversationState");

        if (status) {
            status.textContent = message;
        }

        if (indicator) {
            indicator.title =
                state === "connected"
                    ? "Connected"
                    : state === "connecting"
                        ? "Connecting"
                        : "Disconnected";

            indicator.classList.toggle(
                "bizsuite-voice-chat-connected",
                state === "connected"
            );

            indicator.classList.toggle(
                "bizsuite-voice-chat-connecting",
                state === "connecting"
            );
        }

        if (conversationState) {
            conversationState.textContent =
                state === "connected"
                    ? "Online"
                    : state === "connecting"
                        ? "Connecting"
                        : "Offline";
        }

        const card = $("chatCard");

        if (card) {
            card.classList.toggle(
                "bizsuite-voice-chat-connected",
                state === "connected"
            );
        }
    }

    async function fetchWithTimeout(url, options, timeoutMs) {
        const controller = new AbortController();

        const timeout = setTimeout(
            () => controller.abort(),
            timeoutMs
        );

        try {
            return await fetch(url, {
                ...options,
                signal: controller.signal
            });
        } finally {
            clearTimeout(timeout);
        }
    }

    function setBookingMessage(message, state = "") {
        const messageElement = $("bookingMessage");
        if (!messageElement) return;
        messageElement.textContent = message;
        messageElement.classList.toggle("bizsuite-is-error", state === "error");
        messageElement.classList.toggle("bizsuite-is-success", state === "success");
    }

    function setWizardStep(prefix, step) {
        const form = $(`${prefix}Form`);
        if (!form) return;
        form.dataset.currentStep = String(step);
        form.querySelectorAll("[data-step]").forEach(section => {
            section.hidden = Number(section.dataset.step) !== step;
        });
        const stepper = $(`${prefix}Stepper`);
        stepper?.querySelectorAll("[data-step-indicator]").forEach(item => {
            const number = Number(item.dataset.stepIndicator);
            item.classList.toggle("bizsuite-is-active", number === step);
            item.classList.toggle("bizsuite-is-done", number < step);
            if (number === step) item.setAttribute("aria-current", "step");
            else item.removeAttribute("aria-current");
        });
        stepper?.querySelectorAll("[data-step-line]").forEach(line => {
            line.classList.toggle("bizsuite-is-done", Number(line.dataset.stepLine) < step);
        });
        form.querySelector(".bizsuite-voice-chat-booking-body")?.scrollTo?.({ top: 0 });
    }

    function validateWizardStep(form, step) {
        const section = form.querySelector(`[data-step="${step}"]`);
        if (!section) return true;
        for (const field of section.querySelectorAll("input, select, textarea")) {
            if (!field.checkValidity()) {
                field.reportValidity();
                return false;
            }
        }
        return true;
    }

    function initializeWizard(prefix) {
        const form = $(`${prefix}Form`);
        if (!form) return;
        setWizardStep(prefix, 1);
        form.querySelectorAll("[data-wizard-next]").forEach(button => {
            button.addEventListener("click", () => {
                const current = Number(form.dataset.currentStep);
                if (validateWizardStep(form, current)) setWizardStep(prefix, current + 1);
            });
        });
        form.querySelectorAll("[data-wizard-back]").forEach(button => {
            button.addEventListener("click", () => {
                setWizardStep(prefix, Math.max(1, Number(form.dataset.currentStep) - 1));
            });
        });
        form.querySelectorAll("[data-wizard-restart]").forEach(button => {
            button.addEventListener("click", () => setWizardStep(prefix, 1));
        });
        form.addEventListener("keydown", event => {
            if (event.key !== "Enter" || form.dataset.currentStep !== "1"
                || !(event.target instanceof HTMLInputElement)) return;
            event.preventDefault();
            form.querySelector('[data-step="1"] [data-wizard-next]')?.click();
        });
    }

    function showConfirmedStep(prefix, title, message, rows) {
        const titleElement = $(`${prefix}ConfirmedTitle`);
        const messageElement = $(`${prefix}ConfirmedMessage`);
        const details = $(`${prefix}ConfirmedDetails`);
        if (titleElement) titleElement.textContent = title;
        if (messageElement) messageElement.textContent = message;
        if (details) {
            details.replaceChildren();
            rows.forEach(([label, value]) => {
                const term = document.createElement("dt");
                const description = document.createElement("dd");
                term.textContent = label;
                description.textContent = value || "Not provided";
                details.append(term, description);
            });
        }
        if (prefix === "booking") setBookingMessage("");
        else setLabMessage("");
        setWizardStep(prefix, 3);
    }

    async function readApiError(response) {
        const fallback = `Request failed (${response.status}).`;
        const text = await response.text();
        if (!text.trim()) return fallback;

        let body;
        try {
            body = JSON.parse(text);
        } catch {
            return text.trim().startsWith("<") ? fallback : text.trim();
        }

        if (typeof body === "string" && body.trim()) return body.trim();
        if (body && typeof body === "object") {
            for (const key of ["detail", "title", "message"]) {
                if (typeof body[key] === "string" && body[key].trim()) return body[key].trim();
            }
        }
        return fallback;
    }

    function renderBookingDoctors() {
        const container = $("bookingDoctors");
        const message = $("bookingDoctorMessage");
        if (!container || !message) return;

        container.replaceChildren();
        if (currentBookingDoctors.length === 0) {
            message.textContent = "No doctors are currently accepting online appointments.";
            message.hidden = false;
            return;
        }

        message.hidden = true;
        currentBookingDoctors.forEach(doctor => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "bizsuite-voice-chat-booking-doctor";
            button.setAttribute("aria-pressed", String(
                String(doctor.doctorId) === selectedBookingDoctorId
            ));

            const name = document.createElement("strong");
            name.textContent = doctor.doctorName;
            button.appendChild(name);
            if (doctor.specialty) {
                const specialty = document.createElement("small");
                specialty.textContent = doctor.specialty;
                button.appendChild(specialty);
            }

            button.addEventListener("click", () => selectBookingDoctor(doctor));
            container.appendChild(button);
        });
    }

    function selectBookingDoctor(doctor) {
        bookingLoadGeneration += 1;
        selectedBookingDoctorId = String(doctor.doctorId);
        selectedBookingSlotStart = "";
        currentBookingSlots = [];

        const dateField = $("bookingDateField");
        const dateInput = $("bookingDate");
        const slotsSection = $("bookingSlotsSection");
        const slotsContainer = $("bookingSlots");
        const slotsMessage = $("bookingSlotsMessage");
        const submitButton = $("bookingSubmit");
        const branchDescription = $("bookingBranch");

        if (dateField) dateField.hidden = false;
        if (dateInput) {
            dateInput.disabled = false;
            if (!dateInput.value) dateInput.value = clinicToday;
        }
        if (slotsSection) slotsSection.hidden = true;
        if (slotsContainer) slotsContainer.replaceChildren();
        if (slotsMessage) slotsMessage.hidden = true;
        if (submitButton) submitButton.disabled = true;
        if (branchDescription) {
            branchDescription.textContent =
                `Loading appointment times with ${doctor.doctorName}.`;
        }

        renderBookingDoctors();
        setBookingMessage("Checking appointments for the selected date...");
        void loadBookingSlots();
    }

    function renderBookingSlots() {
        const container = $("bookingSlots");
        const message = $("bookingSlotsMessage");
        const submitButton = $("bookingSubmit");
        if (!container || !message || !submitButton) return;

        container.replaceChildren();
        const doctorSlots = currentBookingSlots.filter(
            slot => String(slot.doctorId) === selectedBookingDoctorId
        );
        if (doctorSlots.length === 0) {
            message.textContent = "No appointment times are scheduled for this doctor on the selected date.";
            message.hidden = false;
            submitButton.disabled = true;
            return;
        }

        doctorSlots.forEach(slot => {
            const isAvailable = slot.isAvailable !== false;
            const button = document.createElement("button");
            button.type = "button";
            button.className = `bizsuite-voice-chat-booking-slot${isAvailable ? "" : " is-booked"}`;
            button.disabled = !isAvailable;
            button.setAttribute("aria-disabled", String(!isAvailable));
            button.setAttribute("aria-pressed", String(slot.startAt === selectedBookingSlotStart));

            const time = document.createElement("strong");
            time.textContent = `${slot.startAt} – ${slot.endAt}`;
            const availability = document.createElement("small");
            availability.textContent = isAvailable ? "Available" : "Booked";
            button.append(time, availability);

            if (isAvailable) {
                button.addEventListener("click", () => {
                    selectedBookingSlotStart = slot.startAt;
                    container.querySelectorAll(".bizsuite-voice-chat-booking-slot").forEach(item => {
                        item.setAttribute("aria-pressed", String(item === button));
                    });
                    submitButton.disabled = false;
                    setBookingMessage("Review your details and book this time.");
                });
            }
            container.appendChild(button);
        });
        const availableCount = doctorSlots.filter(slot => slot.isAvailable !== false).length;
        message.textContent = availableCount > 0
            ? ""
            : "All appointment times for this date are booked.";
        message.hidden = availableCount > 0;
        submitButton.disabled = !selectedBookingSlotStart;
    }

    async function loadBookingDoctors() {
        if (!CONFIG.WIDGET.enableBooking) return;
        const requestGeneration = ++bookingLoadGeneration;
        const doctorContainer = $("bookingDoctors");
        const doctorMessage = $("bookingDoctorMessage");
        const dateInput = $("bookingDate");
        const dateField = $("bookingDateField");
        const slotsSection = $("bookingSlotsSection");
        const slotsContainer = $("bookingSlots");
        const slotsMessage = $("bookingSlotsMessage");
        const submitButton = $("bookingSubmit");
        const branchDescription = $("bookingBranch");
        if (!doctorContainer || !doctorMessage || !dateInput || !submitButton || !branchDescription) return;

        const previousDoctorId = selectedBookingDoctorId;
        doctorContainer.replaceChildren();
        doctorMessage.textContent = "Loading doctors...";
        doctorMessage.hidden = false;
        submitButton.disabled = true;
        setBookingMessage("Checking the clinic schedule...");

        if (!CONFIG.WIDGET.tenantId) {
            currentBookingDoctors = [];
            selectedBookingDoctorId = "";
            renderBookingDoctors();
            branchDescription.textContent = "Online booking is unavailable for this clinic.";
            setBookingMessage("Booking is not configured for this page.", "error");
            return;
        }

        try {
            const query = new URLSearchParams({ tenantId: CONFIG.WIDGET.tenantId });
            const response = await fetchWithTimeout(
                `${CONFIG.API_BASE_URL}/api/voicechat/booking/doctors?${query}`,
                { method: "GET", cache: "no-store" },
                15000
            );
            if (!response.ok) {
                throw new Error(await readApiError(response));
            }

            const result = await response.json();
            if (requestGeneration !== bookingLoadGeneration) return;
            clinicToday = result.today || "";
            currentBookingBranchName = result.branchName || "";
            const lastBookableDate = result.lastBookableDate || clinicToday;
            if (clinicToday) {
                dateInput.min = clinicToday;
                dateInput.max = lastBookableDate;
                const dateOfBirthInput = $("bookingDateOfBirth");
                if (dateOfBirthInput) dateOfBirthInput.max = clinicToday;
            }
            if (!dateInput.value
                || clinicToday && dateInput.value < clinicToday
                || lastBookableDate && dateInput.value > lastBookableDate) {
                dateInput.value = clinicToday;
            }
            currentBookingDoctors = Array.isArray(result.doctors) ? result.doctors : [];
            selectedBookingDoctorId = currentBookingDoctors.some(
                doctor => String(doctor.doctorId) === previousDoctorId
            ) ? previousDoctorId : "";
            currentBookingSlots = [];
            selectedBookingSlotStart = "";
            if (slotsSection) slotsSection.hidden = true;
            if (slotsContainer) slotsContainer.replaceChildren();
            if (slotsMessage) slotsMessage.hidden = true;
            if (!selectedBookingDoctorId) {
                if (dateField) dateField.hidden = false;
                dateInput.disabled = !clinicToday;
            }
            branchDescription.textContent =
                `Choose a date and doctor to see available appointment times at ${result.branchName}.`;
            renderBookingDoctors();
            if (selectedBookingDoctorId) {
                const selectedDoctor = currentBookingDoctors.find(
                    doctor => String(doctor.doctorId) === selectedBookingDoctorId
                );
                if (dateField) dateField.hidden = false;
                dateInput.disabled = !clinicToday;
                if (!dateInput.value) dateInput.value = clinicToday;
                renderBookingDoctors();
                if (selectedDoctor) {
                    branchDescription.textContent =
                        `Showing appointment times with ${selectedDoctor.doctorName}.`;
                }
                if (dateInput.value) {
                    await loadBookingSlots();
                } else {
                    setBookingMessage("Choose a date to view available times.");
                }
            } else {
                setBookingMessage("Choose a doctor to see available times for this date.");
            }
        } catch (error) {
            if (requestGeneration !== bookingLoadGeneration) return;
            currentBookingDoctors = [];
            selectedBookingDoctorId = "";
            currentBookingSlots = [];
            selectedBookingSlotStart = "";
            renderBookingDoctors();
            dateInput.disabled = true;
            if (dateField) dateField.hidden = false;
            if (slotsSection) slotsSection.hidden = true;
            if (slotsContainer) slotsContainer.replaceChildren();
            branchDescription.textContent = "Available appointment times could not be loaded.";
            doctorMessage.textContent = "Unable to load doctors.";
            doctorMessage.hidden = false;
            setBookingMessage(error.message || "Unable to load doctors. Please try again.", "error");
        }
    }

    async function loadBookingSlots() {
        if (!CONFIG.WIDGET.enableBooking) return;
        const requestGeneration = ++bookingLoadGeneration;
        const dateInput = $("bookingDate");
        const slotsSection = $("bookingSlotsSection");
        const slotsMessage = $("bookingSlotsMessage");
        const slotsContainer = $("bookingSlots");
        const submitButton = $("bookingSubmit");
        if (!dateInput || !slotsSection || !slotsMessage || !slotsContainer || !submitButton) return;
        if (!selectedBookingDoctorId || !dateInput.value) return;

        selectedBookingSlotStart = "";
        currentBookingSlots = [];
        slotsSection.hidden = false;
        slotsContainer.replaceChildren();
        slotsMessage.textContent = "Loading available times...";
        slotsMessage.hidden = false;
        submitButton.disabled = true;
        setBookingMessage("Checking available times...");

        try {
            const query = new URLSearchParams({
                tenantId: CONFIG.WIDGET.tenantId,
                date: dateInput.value,
                doctorId: selectedBookingDoctorId
            });
            const response = await fetchWithTimeout(
                `${CONFIG.API_BASE_URL}/api/voicechat/booking/options?${query}`,
                { method: "GET", cache: "no-store" },
                15000
            );
            if (!response.ok) {
                throw new Error(await readApiError(response));
            }

            const result = await response.json();
            if (requestGeneration !== bookingLoadGeneration) return;
            currentBookingBranchName = result.branchName || currentBookingBranchName;
            currentBookingSlots = Array.isArray(result.slots) ? result.slots : [];
            renderBookingSlots();
            const availableCount = currentBookingSlots.filter(slot => slot.isAvailable !== false).length;
            setBookingMessage(
                availableCount > 0
                    ? "Choose an available appointment time."
                    : currentBookingSlots.length > 0
                        ? "All appointment times for this date are booked."
                        : "No appointment times are scheduled for this date."
            );
        } catch (error) {
            if (requestGeneration !== bookingLoadGeneration) return;
            currentBookingSlots = [];
            selectedBookingSlotStart = "";
            renderBookingSlots();
            slotsMessage.textContent = "Unable to load available times.";
            slotsMessage.hidden = false;
            setBookingMessage(error.message || "Unable to load available times. Please try again.", "error");
        }
    }

    function formatBookingDate(value) {
        const date = new Date(`${value}T12:00:00`);
        return Number.isNaN(date.getTime())
            ? value
            : date.toLocaleDateString(undefined, {
                weekday: "long",
                year: "numeric",
                month: "long",
                day: "numeric"
            });
    }

    function formatBookingTime(value) {
        const [hour, minute] = value.split(":").map(Number);
        if (!Number.isInteger(hour) || !Number.isInteger(minute)) return value;
        const suffix = hour >= 12 ? "PM" : "AM";
        return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${suffix}`;
    }

    function addBookingConfirmationDetail(label, value) {
        const details = $("bookingConfirmationDetails");
        if (!details) return;
        const term = document.createElement("dt");
        const description = document.createElement("dd");
        term.textContent = label;
        description.textContent = value || "Not provided";
        details.append(term, description);
    }

    function setBookingConfirmationStatus(message, state = "") {
        const status = $("bookingConfirmationStatus");
        if (!status) return;
        status.textContent = message;
        status.classList.toggle("bizsuite-is-error", state === "error");
        status.classList.toggle("bizsuite-is-success", state === "success");
    }

    function bookingConfirmationRows(booking) {
        return [
            ["Clinic", booking.branchName],
            ["Patient name", booking.request.fullName],
            ["Email", booking.request.email],
            ["Mobile number", booking.request.phone],
            ["Gender", booking.genderLabel],
            [
                "Date of birth",
                booking.request.dateOfBirth ? formatBookingDate(booking.request.dateOfBirth) : "Not provided"
            ],
            ["Doctor", booking.doctorName],
            ["Appointment date", formatBookingDate(booking.request.appointmentDate)],
            [
                "Appointment time",
                `${formatBookingTime(booking.startAt)} – ${formatBookingTime(booking.endAt)}`
            ],
            ["Appointment notes", booking.request.notes || "No notes added"],
            ...(booking.previewOnly
                ? [["Booking mode", "Preview only; no appointment will be created"]]
                : [])
        ];
    }

    function showBookingConfirmation(booking) {
        const review = $("bookingReview");
        const step = review?.closest('.bizsuite-voice-chat-wizard-step[data-step="2"]');
        const title = $("bookingConfirmationTitle");
        const intro = $("bookingConfirmationIntro");
        const confirmButton = $("bookingConfirmationSubmit");
        const backButton = $("bookingConfirmationBack");
        const details = $("bookingConfirmationDetails");
        if (!review || !step || !title || !intro || !confirmButton || !backButton || !details) {
            setBookingMessage("Appointment review is unavailable.", "error");
            return false;
        }

        pendingBooking = booking;
        bookingConfirmationState = "review";
        details.replaceChildren();
        title.textContent = "Confirm appointment details";
        intro.textContent = booking.previewOnly
            ? "Preview only — no appointment will be created."
            : "Review these details before confirming your appointment.";
        confirmButton.textContent = booking.previewOnly ? "Confirm preview" : "Confirm and book";
        confirmButton.hidden = false;
        confirmButton.disabled = false;
        backButton.textContent = "Back to details";
        backButton.disabled = false;
        setBookingConfirmationStatus("");

        bookingConfirmationRows(booking).forEach(([label, value]) =>
            addBookingConfirmationDetail(label, value));

        review.hidden = false;
        step.classList.add("bizsuite-is-reviewing");
        confirmButton.focus();
        return true;
    }

    async function submitAppointment(event) {
        event.preventDefault();
        const form = $("bookingForm");
        const submitButton = $("bookingSubmit");
        const dateInput = $("bookingDate");
        if (!form || !submitButton || !dateInput) return;
        if (!form.reportValidity()) return;

        const selectedSlot = currentBookingSlots.find(slot =>
            String(slot.doctorId) === selectedBookingDoctorId
                && slot.startAt === selectedBookingSlotStart
        );
        const doctor = currentBookingDoctors.find(
            item => String(item.doctorId) === selectedBookingDoctorId
        );
        if (!selectedSlot || !doctor) {
            setBookingMessage("Choose an available doctor, date, and time.", "error");
            return;
        }

        const genderInput = $("bookingGender");
        const notesInput = $("bookingNotes");
        const booking = {
            request: {
                tenantId: CONFIG.WIDGET.tenantId,
                fullName: $("bookingFullName").value.trim(),
                email: $("bookingEmail").value.trim(),
                phone: $("bookingPhone").value.trim(),
                gender: Number(genderInput.value),
                dateOfBirth: $("bookingDateOfBirth").value || null,
                appointmentDate: dateInput.value,
                doctorId: Number(selectedBookingDoctorId),
                startAt: selectedSlot.startAt,
                notes: notesInput?.value.trim() || null
            },
            branchName: currentBookingBranchName,
            doctorName: selectedSlot.doctorName || doctor.doctorName,
            genderLabel: genderInput.selectedOptions[0]?.textContent || "Not provided",
            startAt: selectedSlot.startAt,
            endAt: selectedSlot.endAt,
            previewOnly: CONFIG.WIDGET.previewOnly,
            requiresSlotRefresh: false,
            successMessage: ""
        };

        if (showBookingConfirmation(booking)) {
            submitButton.disabled = true;
            setBookingMessage("Review your appointment details before confirming.");
        }
    }

    async function confirmBookingAppointment() {
        if (!pendingBooking || bookingConfirmationState !== "review") return;
        const confirmButton = $("bookingConfirmationSubmit");
        const backButton = $("bookingConfirmationBack");
        if (!confirmButton || !backButton) return;

        bookingConfirmationState = "saving";
        confirmButton.disabled = true;
        backButton.disabled = true;
        setBookingConfirmationStatus(
            pendingBooking.previewOnly ? "Checking the preview details..." : "Checking availability and booking..."
        );

        if (pendingBooking.previewOnly) {
            pendingBooking.successMessage =
                "Preview complete. No appointment was created. Real bookings are made through the customer-facing portal.";
            pendingBooking.confirmedTitle = "Preview confirmed";
            bookingConfirmationState = "success";
            await closeBookingConfirmation();
            return;
        }

        let booked = false;
        try {
            const response = await fetchWithTimeout(
                `${CONFIG.API_BASE_URL}/api/voicechat/booking/appointments`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(pendingBooking.request)
                },
                20000
            );
            if (!response.ok) {
                if (response.status === 409) pendingBooking.requiresSlotRefresh = true;
                throw new Error(await readApiError(response));
            }

            const result = await response.json();
            pendingBooking.successMessage =
                `${result.message} Reference: ${result.appointmentNumber}.`;
            pendingBooking.reference = result.appointmentNumber;
            pendingBooking.confirmedTitle = "Appointment confirmed";
            bookingConfirmationState = "success";
            booked = true;
        } catch (error) {
            bookingConfirmationState = "review";
            confirmButton.disabled = false;
            backButton.disabled = false;
            setBookingConfirmationStatus(
                error.message || "Unable to book this appointment. Please try again.",
                "error"
            );
        }
        if (booked) await closeBookingConfirmation();
    }

    async function closeBookingConfirmation() {
        if (bookingConfirmationState === "saving") return;
        const review = $("bookingReview");
        const pending = pendingBooking;
        const completed = bookingConfirmationState === "success";
        const wasPreview = pending?.previewOnly === true;
        const refreshSlots = pending?.requiresSlotRefresh === true;
        if (review) {
            review.hidden = true;
            review.closest('.bizsuite-voice-chat-wizard-step[data-step="2"]')?.classList.remove("bizsuite-is-reviewing");
        }
        pendingBooking = null;
        bookingConfirmationState = null;

        if (completed && pending) {
            const rows = [
                ...(pending.reference ? [["Appointment reference", pending.reference]] : []),
                ...bookingConfirmationRows(pending)
            ];
            if (!wasPreview) {
                const form = $("bookingForm");
                const dateInput = $("bookingDate");
                const bookedDate = pending.request.appointmentDate;
                const bookedDoctorId = String(pending.request.doctorId);
                form?.reset();
                if (dateInput) {
                    dateInput.value = bookedDate;
                    dateInput.disabled = !bookedDoctorId;
                }
                selectedBookingDoctorId = bookedDoctorId;
                selectedBookingSlotStart = "";
                renderBookingDoctors();
                await loadBookingSlots();
            } else {
                const submitButton = $("bookingSubmit");
                if (submitButton)
                    submitButton.disabled = !selectedBookingDoctorId || !selectedBookingSlotStart;
            }
            showConfirmedStep("booking", pending.confirmedTitle, pending.successMessage, rows);
            return;
        }

        const submitButton = $("bookingSubmit");
        if (submitButton)
            submitButton.disabled = !selectedBookingDoctorId || !selectedBookingSlotStart;

        if (refreshSlots) {
            selectedBookingSlotStart = "";
            await loadBookingSlots();
        } else {
            setBookingMessage("Choose an available appointment time.");
        }
    }

    function setLabMessage(message, state = "") {
        const element = $("labMessage");
        if (!element) return;
        element.textContent = message;
        element.classList.toggle("bizsuite-is-error", state === "error");
        element.classList.toggle("bizsuite-is-success", state === "success");
    }

    function selectedLabTests() {
        return (labCatalog?.tests || []).filter(test =>
            root.querySelector(`#labTests input[value="${test.testId}"]`)?.checked
        );
    }

    function updateLabSummary() {
        const tests = selectedLabTests();
        const summary = $("labSummary");
        if (!summary) return;
        summary.textContent = tests.length
            ? `${tests.map(test => test.name).join(", ")} — ${labCatalog.currencyCode} ${tests.reduce((sum, test) => sum + Number(test.price), 0).toFixed(2)}`
            : "No tests selected.";
    }

    async function loadLabTests() {
        if (labCatalog) return;
        const message = $("labTestsMessage");
        const reload = $("labReload");
        const submit = $("labSubmit");
        if (!message || !reload || !submit) return;
        message.textContent = "Loading tests...";
        reload.hidden = true;
        submit.disabled = true;
        try {
            const query = new URLSearchParams({ tenantId: CONFIG.WIDGET.tenantId });
            const response = await fetchWithTimeout(`${CONFIG.API_BASE_URL}/api/voicechat/booking/lab-tests?${query}`, {}, 15000);
            if (!response.ok) throw new Error(await readApiError(response));
            const result = await response.json();
            if (!Array.isArray(result.tests) || !Array.isArray(result.times))
                throw new Error("The clinic returned an invalid test catalogue.");
            labCatalog = result;
            $("labBranch").textContent = `Collection at ${result.branchName} or at home.`;
            $("labDate").min = result.today;
            $("labDate").max = result.lastBookableDate;
            $("labDate").value = result.today;
            $("labBirthDate").max = result.today;
            const time = $("labTime");
            result.times.forEach(value => {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = formatBookingTime(value);
                time.appendChild(option);
            });
            const container = $("labTests");
            container.replaceChildren();
            result.tests.forEach(test => {
                const label = document.createElement("label");
                const input = document.createElement("input");
                const text = document.createElement("span");
                input.type = "checkbox";
                input.value = String(test.testId);
                input.addEventListener("change", updateLabSummary);
                text.textContent = `${test.name} — ${result.currencyCode} ${Number(test.price).toFixed(2)}`;
                label.append(input, text);
                container.appendChild(label);
            });
            message.textContent = result.tests.length ? "Select up to 20 tests." : "No tests are available for online booking.";
            submit.disabled = !result.tests.length;
        } catch (error) {
            message.textContent = error.message || "Unable to load tests.";
            reload.hidden = false;
        }
    }

    function showLabConfirmation(event) {
        event.preventDefault();
        const form = $("labForm");
        if (!form?.reportValidity() || !labCatalog) return;
        const tests = selectedLabTests();
        if (!tests.length || tests.length > 20) {
            setLabMessage("Select between 1 and 20 tests.", "error");
            return;
        }
        const type = Number(root.querySelector('input[name="labCollectionType"]:checked')?.value);
        const request = {
            tenantId: CONFIG.WIDGET.tenantId,
            fullName: $("labName").value.trim(),
            email: $("labEmail").value.trim(),
            phone: $("labPhone").value.trim(),
            gender: Number($("labGender").value),
            dateOfBirth: $("labBirthDate").value || null,
            collectionType: type,
            collectionAddress: type === 2 ? $("labAddress").value.trim() : null,
            collectionDate: $("labDate").value,
            collectionTime: $("labTime").value,
            testIds: tests.map(test => test.testId)
        };
        if (type === 2 && !request.collectionAddress) {
            setLabMessage("Enter the home collection address.", "error");
            return;
        }
        const review = $("labReview");
        if (!review) {
            setLabMessage("Lab order review is unavailable.", "error");
            return;
        }
        const details = $("labConfirmationDetails");
        details.replaceChildren();
        const rows = [
            ["Patient", request.fullName], ["Email", request.email], ["Phone", request.phone],
            ["Gender", $("labGender").selectedOptions[0].textContent],
            ["Date of birth", request.dateOfBirth || "Not provided"],
            ["Tests", tests.map(test => test.name).join(", ")],
            ["Test total (before tax)", `${labCatalog.currencyCode} ${tests.reduce((sum, test) => sum + Number(test.price), 0).toFixed(2)}`],
            ["Collection", type === 2 ? "Home collection" : `Visit ${labCatalog.branchName}`],
            ...(type === 2 ? [["Address", request.collectionAddress]] : []),
            ["Preferred date", formatBookingDate(request.collectionDate)],
            ["Preferred time", formatBookingTime(request.collectionTime)]
        ];
        rows.forEach(([label, value]) => {
            const term = document.createElement("dt");
            const description = document.createElement("dd");
            term.textContent = label;
            description.textContent = value;
            details.append(term, description);
        });
        pendingLabOrder = request;
        pendingLabRows = rows;
        $("labConfirmationTitle").textContent = "Review lab order";
        $("labConfirmationStatus").textContent = "";
        $("labConfirmationSubmit").hidden = false;
        $("labConfirmationBack").textContent = "Edit details";
        const step = review.closest('.bizsuite-voice-chat-wizard-step[data-step="2"]');
        if (!step) {
            setLabMessage("Lab order review is unavailable.", "error");
            return;
        }
        review.hidden = false;
        step.classList.add("bizsuite-is-reviewing");
        setLabMessage("");
    }

    async function confirmLabOrder() {
        if (!pendingLabOrder || labSaving) return;
        const submit = $("labConfirmationSubmit");
        const back = $("labConfirmationBack");
        const status = $("labConfirmationStatus");
        labSaving = true;
        submit.disabled = true;
        back.disabled = true;
        status.textContent = CONFIG.WIDGET.previewOnly ? "Checking preview..." : "Sending your order...";
        let completed = null;
        try {
            let message;
            const rows = [...pendingLabRows];
            if (CONFIG.WIDGET.previewOnly) {
                message = "Preview complete. No lab order was created.";
            } else {
                const response = await fetchWithTimeout(`${CONFIG.API_BASE_URL}/api/voicechat/booking/lab-orders`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(pendingLabOrder)
                }, 20000);
                if (!response.ok) throw new Error(await readApiError(response));
                const result = await response.json();
                message = `${result.message} Reference: ${result.orderNumber}.`;
                rows.unshift(["Order reference", result.orderNumber]);
                $("labForm").reset();
                $("labAddressField").hidden = false;
                $("labAddress").required = true;
                $("labDate").value = labCatalog.today;
                updateLabSummary();
            }
            pendingLabOrder = null;
            completed = {
                title: CONFIG.WIDGET.previewOnly ? "Preview complete" : "Order received",
                message,
                rows
            };
        } catch (error) {
            status.textContent = error.message || "Unable to send the lab order. Please try again.";
        } finally {
            labSaving = false;
            submit.disabled = false;
            back.disabled = false;
        }
        if (completed) {
            const review = $("labReview");
            if (review) {
                review.hidden = true;
                review.closest('.bizsuite-voice-chat-wizard-step[data-step="2"]')?.classList.remove("bizsuite-is-reviewing");
            }
            pendingLabRows = [];
            showConfirmedStep("lab", completed.title, completed.message, completed.rows);
        }
    }

    function scrollConversation() {
        const conversation = $("conversation");

        if (conversation) {
            conversation.scrollTop = conversation.scrollHeight;
        }
    }

    /* =====================================================
       MESSAGE UI
    ===================================================== */

    function createDoctorResponseActions(message, content) {
        const actions = document.createElement("div");
        actions.className = "doctor-medicine-assistant-response-actions";

        const trigger = document.createElement("button");
        trigger.type = "button";
        trigger.className = "doctor-medicine-assistant-response-menu-trigger";
        trigger.textContent = "⋮";
        trigger.setAttribute("aria-label", "Response actions");
        trigger.setAttribute("aria-haspopup", "menu");
        trigger.setAttribute("aria-expanded", "false");

        const menu = document.createElement("div");
        menu.className = "doctor-medicine-assistant-response-menu";
        menu.setAttribute("role", "menu");

        const status = document.createElement("span");
        status.className = "doctor-medicine-assistant-response-status";
        status.setAttribute("role", "status");
        status.setAttribute("aria-live", "polite");
        status.hidden = true;

        function syncMenuExpanded() {
            const expanded = actions.classList.contains("is-open") ||
                actions.matches(":hover") ||
                actions.matches(":focus-within");
            trigger.setAttribute("aria-expanded", String(expanded));
        }

        function closeMenu() {
            actions.classList.remove("is-open");
            syncMenuExpanded();
        }

        function addMenuAction(label, action) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "doctor-medicine-assistant-response-menu-item";
            button.setAttribute("role", "menuitem");
            button.textContent = label;
            button.addEventListener("click", async () => {
                const text = content.textContent.trim();
                if (!text) {
                    status.textContent = "There is no response to copy.";
                    status.hidden = false;
                    closeMenu();
                    return;
                }

                try {
                    await action(text);
                } catch (error) {
                    console.error("[BizSuite Voice Chat] Response action failed:", error);
                    status.textContent = error.message || "This action could not be completed.";
                    status.hidden = false;
                }
                closeMenu();
            });
            menu.appendChild(button);
        }

        addMenuAction("Copy", async text => {
            if (!navigator.clipboard?.writeText) {
                throw new Error("Clipboard access is unavailable in this browser.");
            }
            await navigator.clipboard.writeText(text);
            status.textContent = "Copied to clipboard.";
            status.hidden = false;
        });

        addMenuAction("Copy to prescription", text => {
            const assistantBridge = window.bizSuiteDoctorMedicineAssistant;
            if (!assistantBridge?.copyToPrescription) {
                throw new Error("Prescription notes are unavailable.");
            }
            if (!assistantBridge.copyToPrescription(text)) {
                throw new Error("Prescription notes could not be updated.");
            }
        });

        trigger.addEventListener("click", () => {
            const open = !actions.classList.contains("is-open");
            actions.classList.toggle("is-open", open);
            syncMenuExpanded();
        });
        actions.addEventListener("mouseenter", syncMenuExpanded);
        actions.addEventListener("mouseleave", syncMenuExpanded);
        actions.addEventListener("focusin", syncMenuExpanded);
        actions.addEventListener("focusout", () => {
            window.setTimeout(syncMenuExpanded, 0);
        });

        actions.appendChild(trigger);
        actions.appendChild(menu);
        message.appendChild(actions);
        message.appendChild(status);
    }

    function addMessage(text, speaker, allowEmpty = false, withDoctorActions = false) {
        if (!allowEmpty && (!text || !text.trim())) {
            return null;
        }

        const conversation = $("conversation");

        if (!conversation) return null;

        const welcome = $("welcomeMessage");

        if (welcome) {
            welcome.style.display = "none";
        }

        const message = document.createElement("div");

        message.className =
            "bizsuite-voice-chat-message " +
            (speaker === "user"
                ? "bizsuite-voice-chat-user"
                : "bizsuite-voice-chat-assistant");

        const label = document.createElement("span");

        label.className = "voice-chat-speaker";
        label.textContent =
            speaker === "user" ? "You" : "BIZSUITE AI";

        const content = document.createElement("div");

        content.className = "voice-chat-message-content";
        content.textContent = text || "";

        message.appendChild(label);
        message.appendChild(content);
        if (withDoctorActions && speaker === "assistant") {
            message.classList.add("doctor-medicine-assistant-response", "doctor-medicine-assistant-response-pending");
            createDoctorResponseActions(message, content);
        }

        conversation.appendChild(message);

        scrollConversation();

        return {
            message,
            content
        };
    }

    function addUserMessage(text) {
        hideDoctorPromptSuggestions();
        const result = addMessage(text, "user");

        currentUserMessage = result?.message || null;
        currentUserContent = result?.content || null;

        return result;
    }

    function appendUserTranscription(text) {
        if (!text) return;

        if (!currentUserContent) {
            const result = addUserMessage(text);

            if (!result) return;
        } else {
            currentUserContent.textContent = text;
        }

        scrollConversation();
    }

    function appendAssistantText(text) {
        if (!text) return;

        hideThinking();

        if (!currentAssistantContent) {
            const result = addMessage("", "assistant", true, CONFIG.WIDGET.doctorMedicineAssistant);

            if (!result) return;

            currentAssistantMessage = result.message;
            currentAssistantContent = result.content;
        }

        currentAssistantContent.textContent += text;

        scrollConversation();
    }

    function hideDoctorPromptSuggestions() {
        if (!doctorPromptSuggestions) return;
        doctorPromptSuggestions.hidden = true;
        setDoctorPromptSuggestionsExpanded(false);
    }

    function setDoctorPromptSuggestionsExpanded(expanded) {
        if (!doctorPromptSuggestionsList || !doctorPromptSuggestionsToggle) return;
        doctorPromptSuggestionsList.hidden = !expanded;
        doctorPromptSuggestionsToggle.setAttribute("aria-expanded", String(expanded));
        doctorPromptSuggestionsToggle.querySelector(".doctor-medicine-assistant-prompt-suggestions-chevron").textContent = expanded ? "⌃" : "⌄";
    }

    /* =====================================================
       THINKING INDICATOR
    ===================================================== */

    function showThinking(message = "Thinking") {
        const thinking = $("thinkingMessage");
        const thinkingText = $("thinkingText");

        if (!thinking) return;

        if (thinkingText) {
            thinkingText.textContent = message;
        }

        thinking.hidden = false;
        scrollConversation();
    }

    function hideThinking() {
        const thinking = $("thinkingMessage");

        if (thinking) {
            thinking.hidden = true;
        }
    }

    /* =====================================================
       AUDIO PLAYBACK
    ===================================================== */

    async function getPlaybackContext() {
        if (!playbackContext) {
            const AudioContextClass =
                window.AudioContext || window.webkitAudioContext;

            if (!AudioContextClass) {
                throw new Error("Web Audio API is not supported by this browser.");
            }

            playbackContext = new AudioContextClass();
        }

        if (playbackContext.state === "suspended") {
            await playbackContext.resume();
        }

        return playbackContext;
    }

    function playAssistantAudio(base64Data, mimeType) {
        if (!base64Data) return;

        const card = $("chatCard");
        if (!card || card.classList.contains("bizsuite-voice-chat-chat-hidden")) return;

        getPlaybackContext()
            .then(context => {
                if (card.classList.contains("bizsuite-voice-chat-chat-hidden")) return;

                const binary = atob(base64Data);

                if (binary.length < 2) return;

                const sampleCount = Math.floor(binary.length / 2);

                const sampleRateMatch =
                    (mimeType || "").match(/rate=(\d+)/i);

                const sampleRate = sampleRateMatch
                    ? Number(sampleRateMatch[1])
                    : 24000;

                if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
                    throw new Error("Invalid audio sample rate.");
                }

                const bytes = new Uint8Array(binary.length);

                for (let i = 0; i < binary.length; i++) {
                    bytes[i] = binary.charCodeAt(i);
                }

                const view = new DataView(bytes.buffer);

                const audioBuffer = context.createBuffer(
                    1,
                    sampleCount,
                    sampleRate
                );

                const channel = audioBuffer.getChannelData(0);

                for (let i = 0; i < sampleCount; i++) {
                    channel[i] = view.getInt16(i * 2, true) / 32768;
                }

                const source = context.createBufferSource();

                source.buffer = audioBuffer;
                source.connect(context.destination);

                const startTime = Math.max(
                    context.currentTime,
                    nextPlaybackTime
                );

                activeAudioSources.add(source);

                source.onended = () => {
                    activeAudioSources.delete(source);
                };

                source.start(startTime);

                nextPlaybackTime =
                    startTime + audioBuffer.duration;
            })
            .catch(error => {
                log(
                    `Audio playback failed: ${error.message}`,
                    "error"
                );
            });
    }

    function stopAssistantAudio() {
        activeAudioSources.forEach(source => {
            try {
                source.stop();
            } catch (_) { }
        });

        activeAudioSources.clear();

        if (playbackContext) {
            nextPlaybackTime = playbackContext.currentTime;
        }
    }

    /* =====================================================
       MICROPHONE CAPTURE
    ===================================================== */

    function resampleAudio(input, inputRate, outputRate) {
        if (inputRate === outputRate) {
            return input;
        }

        const ratio = inputRate / outputRate;
        const outputLength = Math.floor(input.length / ratio);
        const output = new Float32Array(outputLength);

        for (let i = 0; i < outputLength; i++) {
            const position = i * ratio;
            const index = Math.floor(position);
            const fraction = position - index;

            const first = input[index] || 0;

            const second =
                input[Math.min(index + 1, input.length - 1)] || 0;

            output[i] =
                first + (second - first) * fraction;
        }

        return output;
    }

    function convertToBase64PCM(floatSamples) {
        const bytes = new Uint8Array(floatSamples.length * 2);
        const view = new DataView(bytes.buffer);

        for (let i = 0; i < floatSamples.length; i++) {
            const sample = Math.max(
                -1,
                Math.min(1, floatSamples[i])
            );

            const pcm = sample < 0
                ? sample * 32768
                : sample * 32767;

            view.setInt16(i * 2, pcm, true);
        }

        let binary = "";

        for (let i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
        }

        return btoa(binary);
    }

    function updateMicrophoneControl(isActive) {
        const label = isActive
            ? "Tap microphone to stop talking"
            : "Tap microphone to start talking";
        const mic = $("micButton");

        if (mic) {
            mic.classList.toggle("bizsuite-voice-chat-mic-active", isActive);
            mic.setAttribute("aria-pressed", String(isActive));
            mic.setAttribute("aria-label", label);
            mic.title = label;
        }

        const micLabel = $("micLabel");
        if (micLabel) micLabel.textContent = label;
    }

    async function startMicrophone() {
        if (isClearingConversation || microphoneActive || microphoneStarting) return;

        const startGeneration = ++microphoneStartGeneration;
        microphoneStarting = true;

        try {
            if (!navigator.mediaDevices?.getUserMedia) {
                throw new Error(
                    "Microphone access is unavailable. Please use HTTPS."
                );
            }

            if (!isSetupReady || activeModality !== "voice") {
                await connectVoiceChat(false, "voice");
            }

            if (
                !socket ||
                socket.readyState !== WebSocket.OPEN ||
                !isSetupReady
            ) {
                throw new Error("AI connection is not ready.");
            }

            // Unlock assistant playback from the microphone click.
            await getPlaybackContext();
            if (isClearingConversation || startGeneration !== microphoneStartGeneration) return;

            const stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    channelCount: 1,
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                }
            });

            // If connection was lost while permission was requested,
            // do not leave the microphone running.
            if (isClearingConversation || startGeneration !== microphoneStartGeneration) {
                stream.getTracks().forEach(track => track.stop());
                return;
            }
            if (!socket || socket.readyState !== WebSocket.OPEN || !isSetupReady) {
                stream.getTracks().forEach(track => track.stop());
                throw new Error("AI connection was lost. Please try again.");
            }

            microphoneStream = stream;

            const AudioContextClass =
                window.AudioContext || window.webkitAudioContext;

            captureContext = new AudioContextClass({
                sampleRate: 16000
            });

            await captureContext.resume();
            if (isClearingConversation || startGeneration !== microphoneStartGeneration) {
                await stopMicrophone();
                return;
            }

            microphoneSource =
                captureContext.createMediaStreamSource(microphoneStream);

            microphoneProcessor =
                captureContext.createScriptProcessor(4096, 1, 1);

            microphoneActive = true;

            microphoneProcessor.onaudioprocess = event => {
                if (
                    !microphoneActive ||
                    !socket ||
                    socket.readyState !== WebSocket.OPEN ||
                    !isSetupReady
                ) {
                    return;
                }

                const input =
                    event.inputBuffer.getChannelData(0);

                const pcmSamples = resampleAudio(
                    input,
                    captureContext.sampleRate,
                    16000
                );

                if (!pcmSamples.length) return;

                const base64Audio =
                    convertToBase64PCM(pcmSamples);

                try {
                    socket.send(JSON.stringify({
                        realtimeInput: {
                            audio: {
                                mimeType: "audio/pcm;rate=16000",
                                data: base64Audio
                            }
                        }
                    }));
                } catch (error) {
                    log(
                        `Microphone transmission failed: ${error.message}`,
                        "error"
                    );
                }
            };

            microphoneSource.connect(microphoneProcessor);

            // ScriptProcessor needs a connected output node.
            // Keep its output silent to avoid microphone feedback.
            const silentGain = captureContext.createGain();
            silentGain.gain.value = 0;

            microphoneProcessor.connect(silentGain);
            silentGain.connect(captureContext.destination);

            microphoneProcessor._bizsuiteSilentGain = silentGain;

            updateMicrophoneControl(true);

            setStatus("Listening...", "connected");

            log("Microphone started.");

        } catch (error) {
            if (isClearingConversation || startGeneration !== microphoneStartGeneration) return;
            throw error;
        } finally {
            microphoneStarting = false;
        }
    }

    async function stopMicrophone() {
        if (!microphoneActive && !microphoneStarting) return;

        microphoneActive = false;

        if (
            socket &&
            socket.readyState === WebSocket.OPEN
        ) {
            try {
                socket.send(JSON.stringify({
                    realtimeInput: {
                        audioStreamEnd: true
                    }
                }));
            } catch (_) { }
        }

        if (microphoneProcessor) {
            microphoneProcessor.onaudioprocess = null;

            try {
                microphoneProcessor.disconnect();
            } catch (_) { }

            if (microphoneProcessor._bizsuiteSilentGain) {
                try {
                    microphoneProcessor._bizsuiteSilentGain.disconnect();
                } catch (_) { }
            }

            microphoneProcessor = null;
        }

        if (microphoneSource) {
            try {
                microphoneSource.disconnect();
            } catch (_) { }

            microphoneSource = null;
        }

        if (microphoneStream) {
            microphoneStream.getTracks().forEach(track => track.stop());
            microphoneStream = null;
        }

        if (captureContext) {
            await captureContext.close().catch(() => { });
            captureContext = null;
        }

        updateMicrophoneControl(false);

        if (isSetupReady) {
            setStatus("Connected — ready to help", "connected");
        }

        log("Microphone stopped.");
    }

    /* =====================================================
       TICKET CREATION
    ===================================================== */

    async function createTicket(isVoiceChat) {
        if (CONFIG.WIDGET.doctorMedicineAssistant) {
            log("Requesting doctor assistant connection ticket...");
            const createDoctorTicket = window.bizSuiteDoctorMedicineAssistant?.createVoiceTicket;
            if (typeof createDoctorTicket !== "function") {
                throw new Error("The clinical assistant ticket service is unavailable. Reload the page and try again.");
            }

            const ticket = await createDoctorTicket();
            if (typeof ticket !== "string" || !ticket.trim()) {
                throw new Error("The clinical assistant did not return a connection ticket.");
            }

            log("Doctor assistant connection ticket received.");
            return ticket;
        }

        const payload = {
            TenantId: CONFIG.WIDGET.tenantId,
            IsVoiceChat: isVoiceChat
        };

        log("Requesting connection ticket...");

        const response = await fetchWithTimeout(
            `${CONFIG.API_BASE_URL}/api/voicechat/ticket`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(payload)
            },
            CONFIG.TICKET_TIMEOUT
        );

        const result = await response.json().catch(() => ({}));

        if (!response.ok) {
            const error = new Error(
                result.message ||
                result.error ||
                `Ticket request failed: HTTP ${response.status}`
            );
            if (response.status === 429) {
                const retryAfterSeconds = Number(response.headers.get("Retry-After"));
                error.retryAfterMs = Number.isFinite(retryAfterSeconds)
                    ? Math.max(1, retryAfterSeconds) * 1000
                    : 60000;
            }
            throw error;
        }

        const ticket =
            result.ticket ||
            result.Ticket ||
            result.accessTicket ||
            result.AccessTicket ||
            result.data?.ticket ||
            result.data?.Ticket;

        if (!ticket) {
            throw new Error(
                "Ticket API did not return a connection ticket."
            );
        }

        log("Connection ticket received.");

        return ticket;
    }

    /* =====================================================
       WEBSOCKET URL
    ===================================================== */

    function buildWebSocketUrl(ticket) {
        const apiUrl = new URL(CONFIG.API_BASE_URL);

        apiUrl.protocol =
            apiUrl.protocol === "https:" ? "wss:" : "ws:";

        apiUrl.pathname = "/api/voicechat/connect";
        apiUrl.search = "";
        apiUrl.searchParams.set("ticket", ticket);

        return apiUrl.toString();
    }

    /* =====================================================
       GEMINI READY
    ===================================================== */

    function markGeminiReady(ws) {
        if (ws !== socket || isSetupReady) return;

        isSetupReady = true;
        isConnected = true;
        isConnecting = false;

        reconnectAttempts = 0;

        if (ws._bizsuiteResolveReady) {
            ws._bizsuiteResolveReady();
            ws._bizsuiteResolveReady = null;
            ws._bizsuiteRejectReady = null;
        }

        setStatus("Connected — ready to help", "connected");

        log("Gemini session is ready.");
    }

    function rejectGeminiReady(ws, error) {
        if (ws._bizsuiteRejectReady) {
            ws._bizsuiteRejectReady(error);
            ws._bizsuiteResolveReady = null;
            ws._bizsuiteRejectReady = null;
        }
    }

    /* =====================================================
       WEBSOCKET CONNECTION
    ===================================================== */

    async function connectVoiceChat(force = false, modality = activeModality) {
        if (isDestroyed) {
            throw new Error("Widget has been closed.");
        }

        const modalityChanged = modality !== activeModality;
        if (modalityChanged && microphoneActive) {
            await stopMicrophone();
        }
        force = force || modalityChanged;
        activeModality = modality;

        if (force) {
            connectionGeneration++;

            if (socket) {
                const oldSocket = socket;
                socket = null;

                try {
                    oldSocket.close(1000, "Manual reconnect");
                } catch (_) { }
            }

            isConnected = false;
            isSetupReady = false;
            isConnecting = false;
            connectionPromise = null;

            if (reconnectTimer) {
                clearTimeout(reconnectTimer);
                reconnectTimer = null;
            }
        }

        if (
            socket &&
            socket.readyState === WebSocket.OPEN &&
            isSetupReady
        ) {
            return true;
        }

        if (connectionPromise) {
            return connectionPromise;
        }

        isConnecting = true;
        isConnected = false;
        isSetupReady = false;

        setStatus(`Connecting to ${CONFIG.WIDGET.assistantName}...`, "connecting");

        const generation = ++connectionGeneration;

        const attempt = (async () => {
            let ws = null;

            try {
                const ticket = await createTicket(activeModality === "voice");

                if (
                    isDestroyed ||
                    generation !== connectionGeneration
                ) {
                    throw new Error("Connection attempt was cancelled.");
                }

                const wsUrl = buildWebSocketUrl(ticket);

                log("Opening WebSocket connection...");

                ws = new WebSocket(wsUrl);
                socket = ws;

                const readyPromise = new Promise((resolve, reject) => {
                    ws._bizsuiteResolveReady = resolve;
                    ws._bizsuiteRejectReady = reject;
                });

                let openResolve;
                let openReject;

                const openPromise = new Promise((resolve, reject) => {
                    openResolve = resolve;
                    openReject = reject;
                });

                let opened = false;

                const openTimer = setTimeout(() => {
                    if (!opened) {
                        openReject(
                            new Error("WebSocket connection timed out.")
                        );
                    }
                }, 20000);

                const setupTimer = setTimeout(() => {
                    if (!isSetupReady && ws === socket) {
                        rejectGeminiReady(
                            ws,
                            new Error(
                                "WebSocket opened, but Gemini setup was not confirmed. " +
                                "Check the backend connectionReady message."
                            )
                        );
                    }
                }, CONFIG.SETUP_TIMEOUT);

                ws.onopen = () => {
                    opened = true;
                    clearTimeout(openTimer);

                    if (ws !== socket) return;

                    log("WebSocket transport connected.");

                    setStatus("Connecting to Gemini...", "connecting");

                    openResolve();
                };

                ws.onmessage = event => {
                    if (ws !== socket) return;

                    handleServerMessage(event.data, ws);
                };

                ws.onerror = () => {
                    log("WebSocket transport error.", "error");

                    if (!opened) {
                        clearTimeout(openTimer);

                        openReject(
                            new Error("WebSocket connection failed / Limit crossed for the day")
                        );
                    }
                };

                ws.onclose = event => {
                    clearTimeout(openTimer);
                    clearTimeout(setupTimer);

                    if (ws !== socket) return;

                    socket = null;

                    isConnected = false;
                    isSetupReady = false;
                    isConnecting = false;

                    rejectGeminiReady(
                        ws,
                        new Error(
                            `WebSocket closed before Gemini became ready: ${event.code}`
                        )
                    );

                    if (microphoneActive) {
                        stopMicrophone().catch(() => { });
                    }

                    hideThinking();

                    setStatus(
                        `Disconnected (${event.code})`,
                        "offline"
                    );

                    log(`WebSocket closed: ${event.code}`);

                    if (!ws._bizsuiteServerError) scheduleReconnect();
                };

                await openPromise;

                if (
                    isDestroyed ||
                    generation !== connectionGeneration ||
                    ws !== socket
                ) {
                    clearTimeout(setupTimer);
                    throw new Error("Connection was replaced.");
                }

                await readyPromise;

                clearTimeout(setupTimer);

                if (
                    ws !== socket ||
                    !isSetupReady ||
                    generation !== connectionGeneration
                ) {
                    throw new Error("Gemini connection is not ready.");
                }

                return true;

            } catch (error) {
                if (generation === connectionGeneration) {
                    isConnected = false;
                    isSetupReady = false;
                    isConnecting = false;

                    setStatus(error.message, "offline");

                    log(error.message, "error");
                }

                if (ws && ws === socket) {
                    socket = null;

                    try {
                        ws.close();
                    } catch (_) { }
                }

                throw error;
            }
        })();

        connectionPromise = attempt;

        try {
            return await attempt;
        } finally {
            if (connectionPromise === attempt) {
                connectionPromise = null;
            }
        }
    }

    /* =====================================================
       SERVER MESSAGES
    ===================================================== */

    function handleServerMessage(raw, ws) {
        if (ws !== socket) return;
        if (isClearingConversation && ws === clearingSocket) return;

        let data;

        try {
            data = JSON.parse(raw);
        } catch {
            log("Received non-JSON WebSocket message.");
            return;
        }

        if (
            data.type === "connectionReady" ||
            data.type === "ready"
        ) {
            markGeminiReady(ws);
            return;
        }

        if (data.setupComplete) {
            markGeminiReady(ws);
            return;
        }

        if (data.sessionResumptionUpdate) {
            log("Gemini session resumption update received.");

            // Do not treat a later resumption update as a new response.
            markGeminiReady(ws);
            return;
        }

        if (data.type === "error" || data.error) {
            const errorMessage =
                data.message ||
                data.error?.message ||
                "Unknown server error.";
            const serverError = new Error(errorMessage);
            serverError._bizsuiteServerError = true;
            ws._bizsuiteServerError = true;

            log(`Server error: ${errorMessage}`, "error");

            hideThinking();

            addMessage(
                `Sorry, an error occurred: ${errorMessage}`,
                "assistant"
            );
            rejectGeminiReady(ws, serverError);

            return;
        }

        const serverContent = data.serverContent || {};

        // User speech transcription.
        const inputTranscription =
            serverContent.inputTranscription?.text ||
            serverContent.input_transcription?.text ||
            data.inputTranscription?.text;

        if (inputTranscription) {
            appendUserTranscription(inputTranscription);
        }

        // Assistant output transcription.
        const outputTranscription =
            serverContent.outputTranscription?.text ||
            serverContent.output_transcription?.text ||
            data.outputTranscription?.text;

        if (outputTranscription) {
            appendAssistantText(outputTranscription);
            responseHasStarted = true;
        }

        // Assistant response parts.
        const parts =
            serverContent.modelTurn?.parts ||
            serverContent.model_turn?.parts ||
            [];

        for (const part of parts) {
            if (part.text) {
                appendAssistantText(part.text);
                responseHasStarted = true;
            }

            const inlineData =
                part.inlineData || part.inline_data;

            if (inlineData?.data) {
                playAssistantAudio(
                    inlineData.data,
                    inlineData.mimeType ||
                    inlineData.mime_type ||
                    "audio/pcm;rate=24000"
                );
            }
        }

        if (serverContent.interrupted) {
            hideThinking();
            stopAssistantAudio();
            currentAssistantMessage?.classList.remove("doctor-medicine-assistant-response-pending");
            currentAssistantMessage?.classList.add("doctor-medicine-assistant-response-complete");
        }

        if (serverContent.turnComplete) {
            hideThinking();
            currentAssistantMessage?.classList.remove("doctor-medicine-assistant-response-pending");
            currentAssistantMessage?.classList.add("doctor-medicine-assistant-response-complete");

            currentAssistantMessage = null;
            currentAssistantContent = null;

            currentUserMessage = null;
            currentUserContent = null;

            responseHasStarted = false;
        }
    }

    /* =====================================================
       TEXT CHAT
    ===================================================== */

    async function sendTextMessage() {
        const input = $("textInput");
        const sendButton = $("sendButton");

        if (!input || isClearingConversation) return;

        const text = input.value.trim();

        if (!text) return;

        // Unlock browser audio from the Send button gesture.
        getPlaybackContext().catch(error => {
            log(`Audio context: ${error.message}`, "error");
        });

        if (sendButton) {
            sendButton.disabled = true;
        }

        try {
            if (!isSetupReady) {
                await connectVoiceChat(false, "text");
            }

            if (
                !socket ||
                socket.readyState !== WebSocket.OPEN ||
                !isSetupReady
            ) {
                throw new Error("The AI connection is not ready.");
            }

            addUserMessage(text);

            currentUserMessage = null;
            currentUserContent = null;

            input.value = "";

            currentAssistantMessage = null;
            currentAssistantContent = null;

            showThinking("Thinking");

            socket.send(JSON.stringify({
                clientContent: {
                    turns: [
                        {
                            role: "user",
                            parts: [
                                { text: text }
                            ]
                        }
                    ],
                    turnComplete: true
                }
            }));

            log("Text message sent to Gemini.");

        } catch (error) {
            hideThinking();

            log(
                `Could not send message: ${error.message}`,
                "error"
            );

            if (!isClearingConversation && !error._bizsuiteServerError) {
                addMessage(
                    `Unable to send your message: ${error.message}`,
                    "assistant"
                );
            }

        } finally {
            if (sendButton) {
                sendButton.disabled = isClearingConversation;
            }

            if (!isClearingConversation) input.focus();
        }
    }

    /* =====================================================
       THEME
    ===================================================== */

    function initializeTheme() {
        const card = $("chatCard");
        const button = $("themeButton");

        if (!card || !button) return;

        const savedTheme =
            localStorage.getItem(CONFIG.THEME_KEY) || "light";

        card.classList.toggle(
            "bizsuite-voice-chat-dark",
            savedTheme === "dark"
        );

        button.textContent =
            savedTheme === "dark" ? "☀" : "☾";

        button.addEventListener("click", () => {
            const dark = card.classList.toggle(
                "bizsuite-voice-chat-dark"
            );

            button.textContent = dark ? "☀" : "☾";

            localStorage.setItem(
                CONFIG.THEME_KEY,
                dark ? "dark" : "light"
            );
        });
    }

    /* =====================================================
       RECONNECTION
    ===================================================== */

    function scheduleReconnect(retryAfterMs) {
        if (
            isDestroyed ||
            reconnectTimer ||
            reconnectAttempts >= CONFIG.MAX_RECONNECT_ATTEMPTS
        ) {
            return;
        }

        const delay = Number.isFinite(retryAfterMs) && retryAfterMs > 0
            ? Math.max(CONFIG.RECONNECT_DELAY, retryAfterMs)
            : Math.min(CONFIG.RECONNECT_DELAY * (2 ** reconnectAttempts), 30000);

        reconnectAttempts++;

        reconnectTimer = setTimeout(async () => {
            reconnectTimer = null;

            if (isDestroyed) return;

            try {
                log("Attempting automatic reconnection...");

                await connectVoiceChat();

            } catch (error) {
                log(
                    `Reconnect failed: ${error.message}`,
                    "error"
                );

                scheduleReconnect(error.retryAfterMs);
            }
        }, delay);
    }

    /* =====================================================
       WIDGET INITIALIZATION
    ===================================================== */

    async function clearDoctorConversation(button) {
        if (isClearingConversation) return;

        isClearingConversation = true;
        microphoneStartGeneration++;
        clearingSocket = socket;

        const controls = [
            button,
            $("textInput"),
            $("sendButton"),
            $("micButton"),
            $("connectionButton")
        ].filter(Boolean);
        const wasDisabled = controls.map(control => control.disabled);
        controls.forEach(control => {
            control.disabled = true;
        });

        stopAssistantAudio();
        const conversation = $("conversation");
        const thinking = $("thinkingMessage");
        if (conversation) {
            Array.from(conversation.children).forEach(message => {
                if (message !== thinking && message !== doctorPromptSuggestions) message.remove();
            });
        }
        if (doctorPromptSuggestions) {
            doctorPromptSuggestions.hidden = false;
            setDoctorPromptSuggestionsExpanded(false);
        }
        hideThinking();

        currentAssistantMessage = null;
        currentAssistantContent = null;
        currentUserMessage = null;
        currentUserContent = null;
        responseHasStarted = false;

        const input = $("textInput");
        if (input) input.value = "";

        try {
            if (microphoneActive || microphoneStarting) {
                await stopMicrophone();
            }
            await connectVoiceChat(true, activeModality);
        } catch (error) {
            log(`Could not reset the conversation: ${error.message}`, "error");
            setStatus(
                "Conversation cleared, but a new session could not be started. Use reconnect to continue.",
                "offline"
            );
        } finally {
            isClearingConversation = false;
            clearingSocket = null;
            controls.forEach((control, index) => {
                control.disabled = wasDisabled[index];
            });
        }
    }

    function initializeDoctorAssistantResponseMenuDismissal() {
        if (!CONFIG.WIDGET.doctorMedicineAssistant) return;

        root.addEventListener("click", event => {
            const target = event.target instanceof Element ? event.target : null;
            if (target?.closest(".doctor-medicine-assistant-response-actions")) return;

            root.querySelectorAll(".doctor-medicine-assistant-response-actions.is-open").forEach(actions => {
                actions.classList.remove("is-open");
                actions.querySelector(".doctor-medicine-assistant-response-menu-trigger")
                    ?.setAttribute("aria-expanded", "false");
            });
        });
    }

    function initializeDoctorAssistantHeaderControls() {
        if (!CONFIG.WIDGET.doctorMedicineAssistant) return;

        const themeButton = $("themeButton");
        const headerActions = themeButton?.parentElement;
        const card = $("chatCard");
        if (!themeButton || !headerActions || !card) {
            throw new Error("The doctor assistant header controls are unavailable.");
        }

        const widthButton = document.createElement("button");
        widthButton.type = "button";
        widthButton.className = "bizsuite-voice-chat-icon-button doctor-medicine-assistant-width-toggle";
        widthButton.setAttribute("aria-pressed", "false");

        const widthIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        widthIcon.setAttribute("viewBox", "0 0 24 24");
        widthIcon.setAttribute("width", "16");
        widthIcon.setAttribute("height", "16");
        widthIcon.setAttribute("fill", "none");
        widthIcon.setAttribute("stroke", "currentColor");
        widthIcon.setAttribute("stroke-width", "1.8");
        widthIcon.setAttribute("stroke-linecap", "round");
        widthIcon.setAttribute("stroke-linejoin", "round");
        widthIcon.setAttribute("aria-hidden", "true");

        const widthIconPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
        widthIcon.appendChild(widthIconPath);
        widthButton.appendChild(widthIcon);

        let isExpanded = false;
        const updateWidthButton = () => {
            const label = isExpanded ? "Make assistant narrower" : "Make assistant wider";
            widthButton.title = label;
            widthButton.setAttribute("aria-label", label);
            widthButton.setAttribute("aria-pressed", String(isExpanded));
            widthIconPath.setAttribute(
                "d",
                isExpanded
                    ? "M3 5l7 7-7 7M21 5l-7 7 7 7"
                    : "M8 5l-7 7 7 7M16 5l7 7-7 7"
            );
        };
        updateWidthButton();

        widthButton.addEventListener("click", () => {
            isExpanded = !isExpanded;
            root.style.setProperty(
                "--voice-chat-widget-width",
                `${isExpanded ? 720 : CONFIG.WIDGET.widgetWidth}px`
            );
            updateWidthButton();
        });

        const clearButton = document.createElement("button");
        clearButton.type = "button";
        clearButton.className = "bizsuite-voice-chat-icon-button doctor-medicine-assistant-clear-conversation";
        clearButton.title = "Clear conversation";
        clearButton.setAttribute("aria-label", "Clear conversation");

        const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        icon.setAttribute("viewBox", "0 0 24 24");
        icon.setAttribute("width", "16");
        icon.setAttribute("height", "16");
        icon.setAttribute("fill", "none");
        icon.setAttribute("stroke", "currentColor");
        icon.setAttribute("stroke-width", "1.8");
        icon.setAttribute("stroke-linecap", "round");
        icon.setAttribute("stroke-linejoin", "round");
        icon.setAttribute("aria-hidden", "true");

        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", "M4 7h16M10 11v6m4-6v6M5 7l1 14h12l1-14M9 7V4h6v3");
        icon.appendChild(path);
        clearButton.appendChild(icon);

        clearButton.addEventListener("click", () => {
            if (!window.confirm("Clear this conversation? This cannot be undone.")) return;
            void clearDoctorConversation(clearButton);
        });
        headerActions.insertBefore(clearButton, themeButton);
        headerActions.insertBefore(widthButton, themeButton);
    }

    function initializeDoctorAssistantPromptSuggestions() {
        if (!CONFIG.WIDGET.doctorMedicineAssistant) return;

        const conversation = $("conversation");
        if (!conversation) {
            throw new Error("The doctor assistant conversation area is unavailable.");
        }

        const examples = [
            {
                label: "Tests: diarrhea + HbA1c >7",
                question: "For clinician decision support, what factors and tests may be considered for a patient with diarrhea and HbA1c above 7%? Include relevant red flags.",
            },
            {
                label: "Fever medicine options",
                question: "What general medicine options are commonly considered for fever, and what patient factors, contraindications, and red flags should a clinician check?",
            },
            {
                label: "Generic equivalent",
                question: "What generic equivalents may match [medicine] by active ingredient, strength, dosage form, route, and release characteristics?",
            },
            {
                label: "Products by company",
                question: "Which verified products from [company] contain [medicine/active ingredient] in [country]?",
            },
            {
                label: "Lower-cost equivalent",
                question: "Are there verified lower-cost equivalents for [medicine] in [country] with the same active ingredient, strength, and dosage form?",
            },
            {
                label: "Check medicine spelling",
                question: "Can you check the spelling of this medicine name: [medicine]?",
            },
        ];

        const suggestions = document.createElement("div");
        suggestions.className = "doctor-medicine-assistant-prompt-suggestions";

        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "doctor-medicine-assistant-prompt-suggestions-toggle";
        toggle.setAttribute("aria-expanded", "false");
        toggle.setAttribute("aria-controls", "doctor-assistant-example-prompts");

        const icon = document.createElement("span");
        icon.className = "doctor-medicine-assistant-prompt-suggestions-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = "✦";
        toggle.appendChild(icon);

        const label = document.createElement("span");
        label.className = "doctor-medicine-assistant-prompt-suggestions-label";
        label.textContent = "Try asking";
        toggle.appendChild(label);

        const count = document.createElement("span");
        count.className = "doctor-medicine-assistant-prompt-suggestions-count";
        count.textContent = `${examples.length} examples`;
        toggle.appendChild(count);

        const chevron = document.createElement("span");
        chevron.className = "doctor-medicine-assistant-prompt-suggestions-chevron";
        chevron.setAttribute("aria-hidden", "true");
        chevron.textContent = "⌄";
        toggle.appendChild(chevron);
        suggestions.appendChild(toggle);

        const promptList = document.createElement("div");
        promptList.id = "doctor-assistant-example-prompts";
        promptList.className = "doctor-medicine-assistant-prompt-suggestions-list";
        promptList.setAttribute("role", "group");
        promptList.setAttribute("aria-label", "Example clinical questions");
        promptList.hidden = true;

        const promptHelp = document.createElement("span");
        promptHelp.className = "doctor-medicine-assistant-prompt-suggestions-help";
        promptHelp.textContent = "Choose an example to fill your message.";
        promptList.appendChild(promptHelp);

        const input = $("textInput");
        if (!input) {
            throw new Error("The doctor assistant message input is unavailable.");
        }

        examples.forEach(example => {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = example.label;
            button.setAttribute("aria-label", `Use example question: ${example.label}`);
            button.addEventListener("click", () => {
                input.value = example.question;
                input.focus();
                setDoctorPromptSuggestionsExpanded(false);
            });
            promptList.appendChild(button);
        });

        doctorPromptSuggestions = suggestions;
        doctorPromptSuggestionsList = promptList;
        doctorPromptSuggestionsToggle = toggle;
        toggle.addEventListener("click", () => {
            setDoctorPromptSuggestionsExpanded(toggle.getAttribute("aria-expanded") !== "true");
        });
        suggestions.appendChild(promptList);
        conversation.insertBefore(suggestions, conversation.firstChild);
    }

    function initializeWidget() {
        const launcher = $("chatLauncher");
        const card = $("chatCard");

        const launcherIcon =
            root.querySelector(".bizsuite-voice-chat-launcher-icon");

        const minimize = $("minimizeButton");
        const reconnect = $("connectionButton");
        const mic = $("micButton");
        const input = $("textInput");
        const send = $("sendButton");

        const required = [
            launcher,
            card,
            minimize,
            $("themeButton"),
            reconnect,
            mic,
            input,
            send,
            $("conversation"),
            $("statusLine")
        ];

        if (required.some(element => !element)) {
            throw new Error(
                "Required HTML elements are missing. Check voice-chat.html IDs."
            );
        }
        updateMicrophoneControl(microphoneActive);
        initializeDoctorAssistantHeaderControls();
        initializeDoctorAssistantPromptSuggestions();
        initializeDoctorAssistantResponseMenuDismissal();

        function fitCardToViewport() {
            if (card.classList.contains("bizsuite-voice-chat-chat-hidden")) return;

            card.style.removeProperty("height");
            card.style.removeProperty("max-height");

            const configuredHeight = card.getBoundingClientRect().height;
            const availableHeight = Math.floor(
                window.innerHeight - card.getBoundingClientRect().top - 8
            );
            const height = Math.max(0, Math.min(configuredHeight, availableHeight));

            card.style.height = `${height}px`;
            card.style.maxHeight = `${height}px`;
        }

        cardViewportResizeHandler = fitCardToViewport;
        window.addEventListener("resize", cardViewportResizeHandler);

        const assistantName = $("assistantName");
        const assistantGreeting = $("assistantGreeting");
        const widgetName = CONFIG.WIDGET.assistantName === "Clinic Assistant" && CONFIG.WIDGET.tenantName
            ? CONFIG.WIDGET.tenantName
            : CONFIG.WIDGET.assistantName;
        if (assistantName) {
            assistantName.textContent = widgetName;
        }
        if (assistantGreeting) {
            assistantGreeting.textContent = CONFIG.WIDGET.greeting;
        }
        root.querySelectorAll(".bizsuite-voice-chat-powered-by-name").forEach(element => {
            element.textContent = CONFIG.WIDGET.poweredByName;
        });
        launcher.setAttribute(
            "aria-label",
            `Open ${widgetName}`
        );
        if (/^#[0-9a-f]{6}$/i.test(CONFIG.WIDGET.accentColor)) {
            root.style.setProperty(
                "--voice-chat-accent",
                CONFIG.WIDGET.accentColor
            );
        }
        root.style.setProperty("--voice-chat-widget-width", `${CONFIG.WIDGET.widgetWidth}px`);
        root.style.setProperty("--voice-chat-widget-height", `${CONFIG.WIDGET.widgetHeight}px`);
        root.dataset.position = CONFIG.WIDGET.launcherPosition;
        if (!CONFIG.WIDGET.enableVoiceChat) {
            root.querySelector(".bizsuite-voice-chat-voice-panel")
                ?.classList.add("bizsuite-voice-chat-disabled");
        }
        if (!CONFIG.WIDGET.enableTextChat) {
            root.querySelector(".bizsuite-voice-chat-composer")
                ?.classList.add("bizsuite-voice-chat-disabled");
        }
        const chatTabButton = $("chatTabButton");
        const bookingTabButton = $("bookingTabButton");
        const labTabButton = $("labTabButton");
        if (chatTabButton) chatTabButton.textContent = CONFIG.WIDGET.chatTabLabel;
        if (bookingTabButton) bookingTabButton.textContent = CONFIG.WIDGET.bookingTabLabel;
        if (labTabButton) labTabButton.textContent = CONFIG.WIDGET.labBookingTabLabel;
        const chatEnabled = CONFIG.WIDGET.enableTextChat || CONFIG.WIDGET.enableVoiceChat;
        const bookingEnabled = CONFIG.WIDGET.enableBooking;
        const labEnabled = CONFIG.WIDGET.enableLabBooking;
        const showTabs = [chatEnabled, bookingEnabled, labEnabled].filter(Boolean).length > 1;
        const tabs = root.querySelector(".bizsuite-voice-chat-tabs");
        if (tabs) tabs.hidden = !showTabs;
        if (bookingTabButton) bookingTabButton.hidden = !bookingEnabled;
        if (labTabButton) labTabButton.hidden = !labEnabled;
        if (chatTabButton) chatTabButton.hidden = !chatEnabled;
        if (!chatEnabled) {
            reconnect.classList.add("bizsuite-voice-chat-disabled");
            $("connectionIndicator")?.classList.add("bizsuite-voice-chat-disabled");
        }
        const chatPanel = $("chatPanel");
        const bookingPanel = $("bookingPanel");
        const labPanel = $("labPanel");
        const bookingDate = $("bookingDate");
        const bookingForm = $("bookingForm");
        const bookingConfirmationSubmit = $("bookingConfirmationSubmit");
        const bookingConfirmationBack = $("bookingConfirmationBack");
        const initialPanel = chatEnabled ? chatPanel : bookingEnabled ? bookingPanel : labEnabled ? labPanel : null;
        const tabsAndPanels = [
            [chatTabButton, chatPanel], [bookingTabButton, bookingPanel], [labTabButton, labPanel]
        ];
        tabsAndPanels.forEach(([button, panel]) => {
            const active = panel !== null && panel === initialPanel;
            if (panel) panel.hidden = !active;
            if (button) {
                button.classList.toggle("bizsuite-is-active", active);
                button.setAttribute("aria-selected", String(active));
            }
        });
        if (bookingEnabled && bookingDate) {
            bookingDate.addEventListener("change", () => {
                if (selectedBookingDoctorId) {
                    void loadBookingSlots();
                } else {
                    setBookingMessage("Choose a doctor to see available times for this date.");
                }
            });
        }
        if (bookingEnabled && bookingForm) {
            bookingForm.addEventListener("submit", submitAppointment);
            initializeWizard("booking");
        }
        if (bookingEnabled && bookingConfirmationSubmit) {
            bookingConfirmationSubmit.addEventListener("click", () => {
                void confirmBookingAppointment();
            });
        }
        if (bookingEnabled && bookingConfirmationBack) {
            bookingConfirmationBack.addEventListener("click", () => {
                void closeBookingConfirmation();
            });
        }
        if (initialPanel === bookingPanel && bookingEnabled) void loadBookingDoctors();
        if (initialPanel === labPanel && labEnabled) void loadLabTests();
        if (bookingTabButton && chatTabButton && labTabButton && bookingPanel && chatPanel && labPanel) {
            tabsAndPanels.forEach(([button, panel]) => {
                button.addEventListener("click", () => {
                    tabsAndPanels.forEach(([item, itemPanel]) => {
                        const active = item === button;
                        item.classList.toggle("bizsuite-is-active", active);
                        item.setAttribute("aria-selected", String(active));
                        itemPanel.hidden = !active;
                    });
                    if (panel === bookingPanel) void loadBookingDoctors();
                    if (panel === labPanel) void loadLabTests();
                });
            });
        }
        if (labEnabled) {
            $("labReload")?.addEventListener("click", () => void loadLabTests());
            $("labForm")?.addEventListener("submit", showLabConfirmation);
            initializeWizard("lab");
            $("labDatePicker")?.addEventListener("click", event => {
                event.preventDefault();
                const dateInput = $("labDate");
                if (!dateInput) return;
                if (typeof dateInput.showPicker === "function") dateInput.showPicker();
                else {
                    dateInput.focus();
                    dateInput.click();
                }
            });
            $("labConfirmationSubmit")?.addEventListener("click", () => void confirmLabOrder());
            $("labConfirmationBack")?.addEventListener("click", () => {
                if (labSaving) return;
                const review = $("labReview");
                if (!review) {
                    setLabMessage("Lab order review is unavailable.", "error");
                    return;
                }
                review.hidden = true;
                review.closest('.bizsuite-voice-chat-wizard-step[data-step="2"]')?.classList.remove("bizsuite-is-reviewing");
                pendingLabOrder = null;
                pendingLabRows = [];
                $("labConfirmationStatus").textContent = "";
            });
            root.querySelectorAll('input[name="labCollectionType"]').forEach(input => {
                input.addEventListener("change", () => {
                    const home = input.checked && input.value === "2";
                    $("labAddressField").hidden = !home;
                    $("labAddress").required = home;
                });
            });
        }
        /* Open / close widget */

        function toggleWidget(force) {
            const open =
                typeof force === "boolean"
                    ? force
                    : card.classList.contains(
                        "bizsuite-voice-chat-chat-hidden"
                    );

            card.classList.toggle(
                "bizsuite-voice-chat-chat-hidden",
                !open
            );

            launcher.setAttribute(
                "aria-expanded",
                String(open)
            );

            if (launcherIcon) {
                launcherIcon.textContent = open ? "×" : "✦";
            }

            if (open) {
                fitCardToViewport();
            } else {
                card.style.removeProperty("height");
                card.style.removeProperty("max-height");
                microphoneStartGeneration++;
                stopAssistantAudio();
                if (microphoneActive || microphoneStarting) {
                    stopMicrophone().catch(error => {
                        log(`Microphone stop failed: ${error.message}`, "error");
                    });
                }
            }

            if (open && chatPanel && !chatPanel.hidden) {
                input.focus();
            }
        }

        launcher.addEventListener("click", () => {
            toggleWidget();
        });

        minimize.addEventListener("click", () => {
            toggleWidget(false);
        });

        /* Theme */

        initializeTheme();

        /* Text send */

        send.addEventListener("click", sendTextMessage);

        input.addEventListener("keydown", event => {
            if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                sendTextMessage();
            }
        });

        /* Manual reconnect */

        reconnect.addEventListener("click", async () => {
            reconnect.disabled = true;

            try {
                await connectVoiceChat(true);
            } catch (error) {
                log(
                    `Manual reconnect failed: ${error.message}`,
                    "error"
                );
            } finally {
                reconnect.disabled = false;
            }
        });

        /* Microphone */

        mic.addEventListener("click", async () => {
            if (microphoneStarting) return;

            try {
                if (microphoneActive) {
                    await stopMicrophone();
                } else {
                    await startMicrophone();
                }
            } catch (error) {
                if (isClearingConversation) return;

                log(
                    `Microphone error: ${error.message}`,
                    "error"
                );

                await stopMicrophone();

                if (!isClearingConversation && !error._bizsuiteServerError) {
                    addMessage(
                        `Microphone error: ${error.message}`,
                        "assistant"
                    );
                }
            }
        });

        log("Widget initialized.");

        if (CONFIG.AUTO_CONNECT && chatEnabled) {
            setStatus(`Connecting to ${CONFIG.WIDGET.assistantName}...`, "connecting");
            connectVoiceChat().catch(error => {
                log(
                    `Initial connection failed: ${error.message}`,
                    "error"
                );

                if (!error._bizsuiteServerError) scheduleReconnect(error.retryAfterMs);
            });
        } else if (chatEnabled) {
            setStatus("Send a message or start talking to connect.", "offline");
        }
    }

    /* =====================================================
       LOAD HTML
    ===================================================== */

    async function loadWidget() {
        try {
            if (isDestroyed || !currentScript?.isConnected) return;

            root = document.getElementById("bizsuite-voice-chat");
            if (!root) {
                throw new Error(
                    'Missing <div id="bizsuite-voice-chat"></div> in client.html.'
                );
            }

            const channelFields = ["enableTextChat", "enableVoiceChat", "enableBooking", "enableLabBooking"];
            if (!CONFIG.WIDGET.previewOnly) {
                const query = new URLSearchParams({ tenantId: CONFIG.WIDGET.tenantId });
                const configResponse = await fetchWithTimeout(
                    `${CONFIG.API_BASE_URL}/api/ai-assistant/public-widget-channels?${query}`,
                    { cache: "no-store" },
                    15000
                );
                if (!configResponse.ok) {
                    throw new Error(`Unable to load widget settings: HTTP ${configResponse.status}`);
                }
                const channels = await configResponse.json();
                if (!channels || typeof channels.enabled !== "boolean"
                    || channelFields.some(field => typeof channels[field] !== "boolean")) {
                    throw new Error("The clinic returned invalid widget settings.");
                }
                if (!channels.enabled) {
                    root.replaceChildren();
                    return;
                }
                if (typeof channels.accentColor !== "string"
                    || !/^#[0-9a-f]{6}$/i.test(channels.accentColor)) {
                    throw new Error("The clinic returned an invalid widget accent color.");
                }
                CONFIG.WIDGET.accentColor = channels.accentColor;
                for (const field of channelFields) CONFIG.WIDGET[field] = channels[field];
                activeModality = CONFIG.WIDGET.enableTextChat ? "text" : "voice";
            }
            if (!channelFields.some(field => CONFIG.WIDGET[field])) {
                root.replaceChildren();
                return;
            }

            const response = await fetch(widgetHtmlUrl, {
                cache: "no-cache"
            });

            if (!response.ok) {
                throw new Error(
                    `Unable to load voice-chat.html: HTTP ${response.status}`
                );
            }

            const html = await response.text();

            if (isDestroyed || !currentScript?.isConnected) return;

            root.innerHTML = html;

            const footerDisclaimer = root.querySelector(
                ".bizsuite-voice-chat-footer-note > span:first-child"
            );
            if (!footerDisclaimer) {
                throw new Error("Required assistant footer disclaimer is missing.");
            }
            footerDisclaimer.textContent =
                "AI assistant. Avoid sharing health details; not for emergencies.";

            initializeWidget();

        } catch (error) {
            if (isDestroyed) return;

            console.error(
                "[BizSuite Voice Chat] Initialization error:",
                error
            );

            if (root) {
                const errorBox = document.createElement("div");

                errorBox.textContent =
                    `${CONFIG.WIDGET.assistantName} could not initialize: ${error.message}`;

                errorBox.style.cssText =
                    "padding:12px;color:#b91c1c;font:14px sans-serif;";

                root.appendChild(errorBox);
            }
        }
    }

    /* =====================================================
       CLEANUP
    ===================================================== */

    async function destroyWidget(closeReason) {
        if (isDestroyed) return;

        isDestroyed = true;
        connectionGeneration++;

        window.removeEventListener("beforeunload", handleBeforeUnload);
        window.removeEventListener("bizsuite:doctor-medicine-assistant-destroy", handleWidgetDestroy);
        if (cardViewportResizeHandler) {
            window.removeEventListener("resize", cardViewportResizeHandler);
            cardViewportResizeHandler = null;
        }

        if (reconnectTimer) {
            clearTimeout(reconnectTimer);
            reconnectTimer = null;
        }

        if (microphoneActive || microphoneStarting) {
            await stopMicrophone().catch(error => {
                console.error("[BizSuite Voice Chat] Microphone cleanup failed:", error);
            });
        }

        stopAssistantAudio();

        if (socket) {
            try {
                socket.close(1000, closeReason);
            } catch (_) { }
            socket = null;
        }

        if (playbackContext) {
            await playbackContext.close().catch(error => {
                console.error("[BizSuite Voice Chat] Audio cleanup failed:", error);
            });
            playbackContext = null;
        }
    }

    function handleBeforeUnload() {
        void destroyWidget("Page unloading");
    }

    function handleWidgetDestroy() {
        void destroyWidget("Clinical assistant closed");
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("bizsuite:doctor-medicine-assistant-destroy", handleWidgetDestroy);

    /* =====================================================
       START
    ===================================================== */

    loadWidget();

})();
