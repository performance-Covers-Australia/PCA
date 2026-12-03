(function () {
  const $ = (id) => document.getElementById(id);
  const form = $("order-form");
  const db = pcaClient();
  const MAX_BYTES = PCA_CONFIG.maxLogoMB * 1024 * 1024;
  const ALLOWED = ["image/png", "image/jpeg", "image/webp", "application/pdf"];
  const DRAFT_KEY = "pca-order-draft";
  let sizes = [];
  let logoFile = null;

  $("year").textContent = new Date().getFullYear();
  $("max-mb").textContent = PCA_CONFIG.maxLogoMB;
  if (new URLSearchParams(location.search).get("cancelled")) $("cancelled-msg").classList.remove("hidden");

  // ---------- Load sizes & prices ----------
  async function loadSizes() {
    if (!db) {
      $("setup-warning").classList.remove("hidden");
      $("sizes").innerHTML = '<p class="muted">Sizes will appear here once the shop is connected.</p>';
      $("pay-btn").disabled = true;
      return;
    }
    const { data, error } = await db.from("sizes").select("*").eq("active", true).order("sort");
    if (error || !data || !data.length) {
      $("sizes").innerHTML = '<p class="notice error">We couldn\'t load cover sizes. Please refresh the page, or email us if it keeps happening.</p>';
      $("pay-btn").disabled = true;
      return;
    }
    sizes = data;
    $("sizes").innerHTML = data
      .map(
        (s) => `<label class="choice"><input type="radio" name="size_id" value="${escapeHTML(s.id)}" required>
          <span class="box"><strong>${escapeHTML(s.label)}</strong><small>${escapeHTML(s.description || "")}</small>
          <span class="p">${formatAUD(s.indoor_price_cents)} – ${formatAUD(s.outdoor_price_cents)}</span></span></label>`
      )
      .join("");
    restoreDraft();
    update();
  }

  // ---------- Summary ----------
  function current() {
    const fd = new FormData(form);
    const size = sizes.find((s) => s.id === fd.get("size_id"));
    const type = fd.get("cover_type");
    return { fd, size, type };
  }

  function update() {
    const { fd, size, type } = current();
    const car = [fd.get("car_year"), fd.get("car_make"), fd.get("car_model")].map((v) => (v || "").trim()).filter(Boolean).join(" ");
    $("s-car").textContent = car || "–";
    $("s-size").textContent = size ? size.label : "–";
    $("s-type").textContent = type ? type[0].toUpperCase() + type.slice(1) : "–";
    $("s-logo").textContent = logoFile ? "Yes" : "None";
    $("s-total").textContent = size && type ? formatAUD(size[type + "_price_cents"]) : "–";
    document.querySelectorAll("[data-type-price]").forEach((el) => {
      el.textContent = size ? formatAUD(size[el.dataset.typePrice + "_price_cents"]) : "";
    });
    saveDraft();
  }

  // Keep typed details if the customer leaves for payment and comes back.
  function saveDraft() {
    try {
      const obj = {};
      new FormData(form).forEach((v, k) => { if (k !== "logo") obj[k] = v; });
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(obj));
    } catch (_) {}
  }
  function restoreDraft() {
    try {
      const obj = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "{}");
      for (const [k, v] of Object.entries(obj)) {
        const els = form.elements[k];
        if (!els) continue;
        if (els instanceof RadioNodeList) { els.forEach((r) => (r.checked = r.value === v)); }
        else els.value = v;
      }
    } catch (_) {}
  }

  form.addEventListener("input", update);
  form.addEventListener("change", update);

  // ---------- Logo upload ----------
  function setLogo(file) {
    showError("");
    if (file && !ALLOWED.includes(file.type)) return showError("That logo file type isn't supported. Please use PNG, JPG, WEBP or PDF.");
    if (file && file.size > MAX_BYTES) return showError(`That logo is too big. Please use a file under ${PCA_CONFIG.maxLogoMB} MB.`);
    logoFile = file || null;
    $("logo-name").textContent = file ? file.name : "";
    $("logo-remove").classList.toggle("hidden", !file);
    const img = $("logo-preview");
    if (file && file.type.startsWith("image/")) {
      img.src = URL.createObjectURL(file);
      img.classList.remove("hidden");
    } else {
      img.classList.add("hidden");
      img.removeAttribute("src");
    }
    update();
  }
  $("logo").addEventListener("change", (e) => setLogo(e.target.files[0]));
  $("logo-remove").addEventListener("click", () => { $("logo").value = ""; setLogo(null); });
  const dz = $("dropzone");
  ["dragenter", "dragover"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("drag"); }));
  ["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("drag"); }));
  dz.addEventListener("drop", (e) => { if (e.dataTransfer.files[0]) setLogo(e.dataTransfer.files[0]); });

  // ---------- Submit ----------
  function showError(msg) {
    const el = $("form-error");
    el.textContent = msg;
    el.classList.toggle("hidden", !msg);
  }

  function validate(fd) {
    const req = { car_make: "car make", car_model: "car model", car_year: "car year", customer_name: "full name", phone: "phone number", email: "email", address_line1: "delivery address", suburb: "suburb", state: "state", postcode: "postcode" };
    for (const [k, label] of Object.entries(req)) {
      if (!String(fd.get(k) || "").trim()) { form.elements[k].focus(); return `Please enter your ${label}.`; }
    }
    const year = Number(fd.get("car_year"));
    if (!/^\d{4}$/.test(fd.get("car_year")) || year < 1900 || year > new Date().getFullYear() + 1) { form.elements.car_year.focus(); return "Please enter the car's year as four digits, e.g. 2019."; }
    if (!fd.get("size_id")) return "Please choose your car size.";
    if (!fd.get("cover_type")) return "Please choose indoor or outdoor.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fd.get("email"))) { form.elements.email.focus(); return "Please check your email address."; }
    if (!/^\d{4}$/.test(fd.get("postcode"))) { form.elements.postcode.focus(); return "Please enter a 4-digit postcode."; }
    return "";
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!db) return;
    const { fd } = current();
    const err = validate(fd);
    if (err) return showError(err);
    showError("");

    const btn = $("pay-btn");
    btn.disabled = true;
    btn.textContent = "Please wait…";

    try {
      let logo_path = null;
      if (logoFile) {
        btn.textContent = "Uploading logo…";
        const ext = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf" }[logoFile.type];
        const path = `uploads/${crypto.randomUUID()}.${ext}`;
        const { error } = await db.storage.from("logos").upload(path, logoFile, { contentType: logoFile.type, upsert: false });
        if (error) throw new Error("We couldn't upload your logo. Please try again, or order without it and email us the logo.");
        logo_path = path;
      }

      btn.textContent = "Going to payment…";
      const payload = { logo_path };
      ["car_make", "car_model", "car_year", "size_id", "cover_type", "customer_name", "phone", "email", "address_line1", "address_line2", "suburb", "state", "postcode", "notes"].forEach((k) => {
        payload[k] = String(fd.get(k) || "").trim();
      });

      const { data, error } = await db.functions.invoke("create-checkout", { body: payload });
      if (error || !data || !data.url) {
        let msg = "Something went wrong starting the payment. You haven't been charged. Please try again.";
        try { const body = await error?.context?.json(); if (body?.error) msg = body.error; } catch (_) {}
        throw new Error(msg);
      }
      location.href = data.url;
    } catch (ex) {
      showError(ex.message);
      btn.disabled = false;
      btn.textContent = "Continue to secure payment";
    }
  });

  loadSizes();
})();
