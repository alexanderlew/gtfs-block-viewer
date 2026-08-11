// =========================
// CONFIG
// =========================

const DEFAULT_ROUTE_COLOR = "#4e79a7";

let gtfs = {
  routes: [],
  trips: [],
  stopTimes: [],
  calendar: [],
  calendarDates: [],
  stops: []
};

let processedTrips = [];
let currentRouteId = null;

// =========================
// PROGRESS
// =========================

function setProgress(percent, label) {
  const bar = document.getElementById("progressBar");

  if (!bar) return;

  bar.style.width = percent + "%";
  bar.textContent = label;
}

// =========================
// TIME HELPERS
// =========================

function timeToSeconds(t) {
  if (!t || t.trim() === "") return null;

  const parts = t.split(":").map(Number);

  if (parts.length !== 3) return null;

  return parts[0] * 3600 +
         parts[1] * 60 +
         parts[2];
}

function formatTime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);

  return `${h}:${String(m).padStart(2, "0")}`;
}

function floorHour(sec) {
  return Math.floor(sec / 3600) * 3600;
}

function ceilHour(sec) {
  return Math.ceil(sec / 3600) * 3600;
}

// =========================
// ROUTE HELPERS
// =========================

function getRouteLabel(route) {

  if (!route) return "";

  return (
    route.route_short_name ||
    route.route_long_name ||
    route.route_id ||
    ""
  ).toString();
}

function routeSortValue(route) {

  const label = getRouteLabel(route);

  const num = Number(label);

  return isNaN(num) ? label : num;
}

// =========================
// ZIP LOADING
// =========================

document.getElementById("gtfsFile").addEventListener("change", async e => {

  const file = e.target.files[0];

  if (!file) return;

  setProgress(5, "Reading ZIP...");

  const zip = await JSZip.loadAsync(file);

  async function readCSV(name) {

    if (!zip.file(name)) return [];

    const text = await zip.file(name).async("string");

    const parsed = Papa.parse(text, {
      header: true,
      skipEmptyLines: true,
      transformHeader: h =>
        h.trim().replace(/^\uFEFF/, "")
    }).data;

    return parsed.filter(
      row => row && Object.keys(row).length > 0
    );
  }

  setProgress(20, "Parsing GTFS files...");

  gtfs.routes =
    await readCSV("routes.txt");

  gtfs.trips =
    await readCSV("trips.txt");

  gtfs.stopTimes =
    await readCSV("stop_times.txt");

  gtfs.calendar =
    await readCSV("calendar.txt");

  gtfs.calendarDates =
    await readCSV("calendar_dates.txt");

  // Needed for non-revenue stop names.
  gtfs.stops =
    await readCSV("stops.txt");

  setProgress(
    45,
    "Computing trip start/end times..."
  );

  computeTripTimes();

  setProgress(
    65,
    "Building route selector..."
  );

  buildRouteButtons();

  setProgress(100, "Ready");
});

// =========================
// DATE CHANGE
// =========================

document.getElementById("serviceDate")
  .addEventListener("change", () => {

    if (currentRouteId) {
      drawForRoute(currentRouteId);
    }
  });

// =========================
// NON-REVENUE SETTING CHANGE
// =========================

document.getElementById("showNonRevenue")
  .addEventListener("change", () => {

    if (currentRouteId) {
      drawForRoute(currentRouteId);
    }
  });

// =========================
// COMPUTE TRIP START/END
// =========================

function computeTripTimes() {

  const grouped =
    d3.group(
      gtfs.stopTimes,
      d => d.trip_id
    );

  // Create stop_id -> stop_name lookup.
  const stopsById =
    Object.fromEntries(
      gtfs.stops.map(s => [
        s.stop_id,
        s.stop_name || s.stop_id
      ])
    );

  processedTrips =
    gtfs.trips.map(trip => {

      let stops =
        grouped.get(trip.trip_id);

      if (!stops || stops.length === 0)
        return null;

      // Make sure stop sequence is reliable.
      stops =
        stops.slice().sort((a, b) => {

          const sa = Number(a.stop_sequence);
          const sb = Number(b.stop_sequence);

          if (!isNaN(sa) && !isNaN(sb)) {
            return sa - sb;
          }

          return 0;
        });

      const first = stops[0];
      const last =
        stops[stops.length - 1];

      const start =
        timeToSeconds(first.departure_time) ??
        timeToSeconds(first.arrival_time);

      const end =
        timeToSeconds(last.arrival_time) ??
        timeToSeconds(last.departure_time);

      if (start === null || end === null)
        return null;

      return {

        ...trip,

        start,
        end,

        block_id:
          trip.block_id ||
          `trip_${trip.trip_id}`,

        // Store endpoints for
        // non-revenue calculations.
        first_stop_id:
          first.stop_id,

        last_stop_id:
          last.stop_id,

        first_stop_name:
          stopsById[first.stop_id] ||
          first.stop_id ||
          "",

        last_stop_name:
          stopsById[last.stop_id] ||
          last.stop_id ||
          ""
      };

    }).filter(Boolean);
}

// =========================
// ROUTE BUTTONS
// =========================

function buildRouteButtons() {

  const container =
    document.getElementById("routeButtons");

  container.innerHTML = "";

  gtfs.routes
    .sort((a, b) => {

      const A = routeSortValue(a);
      const B = routeSortValue(b);

      return A > B ? 1 :
             A < B ? -1 :
             0;
    })
    .forEach(route => {

      const btn =
        document.createElement("button");

      btn.className =
        "btn btn-sm btn-primary m-1";

      btn.textContent =
        getRouteLabel(route);

      btn.onclick = () => {

        currentRouteId =
          route.route_id;

        // Preserve active route styling.
        document
          .querySelectorAll(
            "#routeButtons button"
          )
          .forEach(b =>
            b.classList.remove("active")
          );

        btn.classList.add("active");

        drawForRoute(route.route_id);
      };

      container.appendChild(btn);
    });
}

// =========================
// SERVICE DATE LOGIC
// =========================

function getActiveServiceIds(dateStr) {

  const d = new Date(dateStr);

  const ymd =
    dateStr.replaceAll("-", "");

  const weekday = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday"
  ][d.getDay()];

  const active = new Set();

  gtfs.calendar.forEach(c => {

    if (
      ymd >= c.start_date &&
      ymd <= c.end_date &&
      c[weekday] === "1"
    ) {
      active.add(c.service_id);
    }

  });

  gtfs.calendarDates.forEach(cd => {

    if (cd.date === ymd) {

      if (cd.exception_type === "1") {
        active.add(cd.service_id);
      }

      if (cd.exception_type === "2") {
        active.delete(cd.service_id);
      }
    }

  });

  return active;
}

// =========================
// DRAW FILTERING
// =========================

function drawForRoute(routeId) {

  const date =
    document.getElementById(
      "serviceDate"
    ).value;

  if (!date) {

    alert(
      "Select service date first"
    );

    return;
  }

  currentRouteId = routeId;

  const activeServices =
    getActiveServiceIds(date);

  const serviceTrips =
    processedTrips.filter(t =>
      activeServices.has(
        t.service_id
      )
    );

  const selectedRouteTrips =
    serviceTrips.filter(t =>
      t.route_id === routeId
    );

  const blocks =
    new Set(
      selectedRouteTrips.map(
        t => t.block_id
      )
    );

  const blockTrips =
    serviceTrips.filter(t =>
      blocks.has(t.block_id)
    );

  drawChart(blockTrips);
}

// =========================
// NON-REVENUE
// =========================

function getNonRevenueSegments(trips) {

  const segments = [];

  /*
   * Group trips by block.
   *
   * Each gap between consecutive trips
   * represents potential non-revenue time.
   */
  const tripsByBlock =
    d3.group(
      trips,
      d => d.block_id
    );

  tripsByBlock.forEach(blockTrips => {

    const ordered =
      blockTrips
        .slice()
        .sort(
          (a, b) =>
            a.start - b.start
        );

    for (
      let i = 0;
      i < ordered.length - 1;
      i++
    ) {

      const previous =
        ordered[i];

      const next =
        ordered[i + 1];

      /*
       * Non-revenue gap:
       *
       * previous trip ends
       *       ↓
       *       ↓ gap
       *       ↓
       * next trip starts
       */
      const gap =
        next.start - previous.end;

      /*
       * Ignore gaps <= 1 minute.
       *
       * These are assumed to be
       * interlines where the vehicle
       * simply changes route/trip
       * at the same location.
       */
      if (gap <= 60) {
        continue;
      }

      segments.push({

        block_id:
          previous.block_id,

        start:
          previous.end,

        end:
          next.start,

        duration:
          gap,

        fromStop:
          previous.last_stop_name,

        toStop:
          next.first_stop_name,

        previousTripId:
          previous.trip_id,

        nextTripId:
          next.trip_id
      });
    }

  });

  return segments;
}

// =========================
// NON-REVENUE TOOLTIP
// =========================

function nonRevenueTooltipText(d) {

  const minutes =
    Math.round(
      d.duration / 60
    );

  const lines = [
    `Non-revenue time: ${minutes} min`
  ];

  /*
   * If the vehicle ends and begins
   * at the same stop, describe it as
   * "At".
   */
  if (
    d.fromStop &&
    d.toStop &&
    d.fromStop.trim() !== "" &&
    d.fromStop.trim() ===
      d.toStop.trim()
  ) {

    lines.push(
      `At: ${d.fromStop}`
    );

  } else {

    if (d.fromStop) {

      lines.push(
        `From: ${d.fromStop}`
      );
    }

    if (d.toStop) {

      lines.push(
        `To: ${d.toStop}`
      );
    }
  }

  return lines.join("\n");
}

// =========================
// CHART
// =========================

function drawChart(trips) {

  const svg =
    d3.select("#chart");

  svg.selectAll("*").remove();

  if (!trips.length) return;

  const routesById =
    Object.fromEntries(
      gtfs.routes.map(
        r => [r.route_id, r]
      )
    );

  // =========================
  // BLOCK ORDER
  // =========================

  const blockStart =
    d3.rollup(
      trips,
      v => d3.min(
        v,
        d => d.start
      ),
      d => d.block_id
    );

  const blocks =
    Array.from(
      blockStart.entries()
    )
    .sort(
      (a, b) => a[1] - b[1]
    )
    .map(d => d[0]);

  const margin = {
    top: 20,
    right: 20,
    bottom: 40,
    left: 160
  };

  const containerWidth =
    document
      .getElementById("chart")
      .parentElement
      .clientWidth;

  const width =
    Math.max(
      containerWidth,
      600
    );

  const rowHeight = 36;

  const height =
    blocks.length *
      rowHeight +
    margin.top +
    margin.bottom;

  svg
    .attr("width", width)
    .attr("height", height);

  // =========================
  // TIME SCALE
  // =========================

  const minTime =
    floorHour(
      d3.min(
        trips,
        d => d.start
      )
    );

  const maxTime =
    ceilHour(
      d3.max(
        trips,
        d => d.end
      )
    );

  const xBase =
    d3.scaleLinear()
      .domain([
        minTime,
        maxTime
      ])
      .range([
        margin.left,
        width - margin.right
      ]);

  // =========================
  // Y SCALE
  // =========================

  const y =
    d3.scaleBand()
      .domain(blocks)
      .range([
        margin.top,
        height - margin.bottom
      ])
      .padding(0.2);

  // =========================
  // X AXIS
  // =========================

  const xAxisG =
    svg.append("g")
      .attr(
        "transform",
        `translate(0,${
          height - margin.bottom
        })`
      );

  // =========================
  // Y AXIS
  // =========================

  svg.append("g")
    .attr(
      "transform",
      `translate(${margin.left},0)`
    )
    .call(
      d3.axisLeft(y)
    );

  // =========================
  // CLIP PATH
  // =========================

  /*
   * This prevents bars and
   * non-revenue lines from
   * appearing over the block ID
   * axis when panning.
   */
  svg.append("clipPath")
    .attr(
      "id",
      "plotClip"
    )
    .append("rect")
    .attr(
      "x",
      margin.left
    )
    .attr(
      "y",
      0
    )
    .attr(
      "width",
      width -
        margin.left -
        margin.right
    )
    .attr(
      "height",
      height
    );

  const chartG =
    svg.append("g")
      .attr(
        "clip-path",
        "url(#plotClip)"
      );

  // =========================
  // COLORS
  // =========================

  function getColor(routeId) {

    const r =
      routesById[routeId];

    if (
      r &&
      r.route_color &&
      r.route_color.trim() !== ""
    ) {

      return "#" +
        r.route_color;
    }

    return DEFAULT_ROUTE_COLOR;
  }

  // =========================
  // TRIP BARS
  // =========================

  const tripG =
    chartG
      .selectAll("g.trip")
      .data(trips)
      .enter()
      .append("g")
      .attr(
        "class",
        "trip"
      );

  tripG
    .append("rect")
    .attr(
      "y",
      d => y(d.block_id)
    )
    .attr(
      "height",
      y.bandwidth()
    )
    .attr(
      "fill",
      d => getColor(
        d.route_id
      )
    )
    .append("title")
    .text(d => {

      const r =
        routesById[d.route_id];

      return `${getRouteLabel(r)} ${
        d.trip_headsign || ""
      }
${formatTime(d.start)}-${formatTime(d.end)}
Trip ${d.trip_id}
Block ${d.block_id}`;
    });

  tripG
    .append("text")
    .attr(
      "y",
      d =>
        y(d.block_id) +
        y.bandwidth() / 2 +
        4
    )
    .attr(
      "fill",
      "white"
    )
    .attr(
      "font-size",
      11
    );

  // =========================
  // NON-REVENUE DATA
  // =========================

  const showNonRevenue =
    document
      .getElementById(
        "showNonRevenue"
      )
      .checked;

  const nonRevenue =
    showNonRevenue
      ? getNonRevenueSegments(trips)
      : [];

  // =========================
  // NON-REVENUE GROUP
  // =========================

  const nonRevenueG =
    chartG
      .append("g")
      .attr(
        "class",
        "non-revenue"
      );

  /*
   * Visible dotted lines.
   */
  const nonRevenueLines =
    nonRevenueG
      .selectAll(
        "line.non-revenue-line"
      )
      .data(nonRevenue)
      .enter()
      .append("line")
      .attr(
        "class",
        "non-revenue-line"
      )
      .attr(
        "stroke",
        "#555"
      )
      .attr(
        "stroke-width",
        2
      )
      .attr(
        "stroke-dasharray",
        "3,3"
      )
      .attr(
        "pointer-events",
        "none"
      );

  /*
   * Invisible wider hit area.
   *
   * This makes short non-revenue
   * segments easier to hover over
   * than the actual 2px dotted line.
   */
  const nonRevenueHitAreas =
    nonRevenueG
      .selectAll(
        "line.non-revenue-hit"
      )
      .data(nonRevenue)
      .enter()
      .append("line")
      .attr(
        "class",
        "non-revenue-hit"
      )
      .attr(
        "stroke",
        "transparent"
      )
      .attr(
        "stroke-width",
        12
      )
      .style(
        "cursor",
        "help"
      );

  /*
   * Native browser tooltip.
   */
  nonRevenueHitAreas
    .append("title")
    .text(
      nonRevenueTooltipText
    );

  // =========================
  // RENDER
  // =========================

  function render(transform) {

    const zx =
      transform.rescaleX(
        xBase
      );

    // -------------------------
    // Axis
    // -------------------------

    drawXAxis(
      xAxisG,
      zx
    );

    // -------------------------
    // Trip bars
    // -------------------------

    tripG
      .select("rect")
      .attr(
        "x",
        d => zx(d.start)
      )
      .attr(
        "width",
        d =>
          Math.max(
            1,
            zx(d.end) -
              zx(d.start)
          )
      );

    // -------------------------
    // Trip labels
    // -------------------------

    tripG
      .select("text")
      .attr(
        "x",
        d =>
          zx(d.start) + 4
      )
      .text(function(d) {

        const r =
          routesById[
            d.route_id
          ];

        const label =
          `${getRouteLabel(r)} ${
            d.trip_headsign || ""
          } ${
            formatTime(d.start)
          }-${
            formatTime(d.end)
          }`;

        const availableWidth =
          zx(d.end) -
          zx(d.start) -
          8;

        return truncateToWidth(
          this,
          label,
          availableWidth
        );
      });

    // -------------------------
    // Non-revenue lines
    // -------------------------

    const nonRevenueY =
      d =>
        y(d.block_id) +
        y.bandwidth() / 2;

    nonRevenueLines
      .attr(
        "x1",
        d => zx(d.start)
      )
      .attr(
        "x2",
        d => zx(d.end)
      )
      .attr(
        "y1",
        nonRevenueY
      )
      .attr(
        "y2",
        nonRevenueY
      );

    nonRevenueHitAreas
      .attr(
        "x1",
        d => zx(d.start)
      )
      .attr(
        "x2",
        d => zx(d.end)
      )
      .attr(
        "y1",
        nonRevenueY
      )
      .attr(
        "y2",
        nonRevenueY
      );
  }

  // =========================
  // ZOOM / PAN
  // =========================

  const zoom =
    d3.zoom()
      .scaleExtent([
        1,
        20
      ])
      .translateExtent([
        [
          margin.left,
          0
        ],
        [
          width -
            margin.right,
          0
        ]
      ])
      .on(
        "zoom",
        e =>
          render(
            e.transform
          )
      );

  svg.call(zoom);

  // Initial render.
  render(
    d3.zoomIdentity
  );
}

// =========================
// X AXIS
// =========================

function drawXAxis(
  axisGroup,
  scale
) {

  const domain =
    scale.domain();

  const ticks =
    generateTimeTicks(
      domain[0],
      domain[1],
      scale
    );

  axisGroup.call(
    d3.axisBottom(scale)
      .tickValues(ticks)
      .tickFormat(formatTime)
  );
}

// =========================
// ADAPTIVE TIME TICKS
// =========================

function generateTimeTicks(
  minSec,
  maxSec,
  scale
) {

  /*
   * Determine how many pixels
   * are available for one hour
   * at the current zoom level.
   */
  const pixelsPerHour =
    Math.abs(
      scale(minSec + 3600) -
      scale(minSec)
    );

  let step;

  /*
   * Zoomed out:
   * one label per hour.
   */
  if (pixelsPerHour < 85) {

    step = 60 * 60;

  /*
   * Medium zoom:
   * labels every 30 minutes.
   */
  } else if (
    pixelsPerHour < 170
  ) {

    step = 30 * 60;

  /*
   * Zoomed in:
   * labels every 15 minutes.
   */
  } else {

    step = 15 * 60;
  }

  const start =
    Math.ceil(
      minSec / step
    ) * step;

  const ticks = [];

  for (
    let t = start;
    t <= maxSec;
    t += step
  ) {

    ticks.push(t);
  }

  return ticks;
}

// =========================
// TEXT TRUNCATION
// =========================

function truncateToWidth(
  node,
  text,
  maxWidth
) {

  const sel =
    d3.select(node);

  sel.text(text);

  if (maxWidth <= 0) {
    return "";
  }

  while (
    node.getComputedTextLength() >
      maxWidth &&
    text.length > 0
  ) {

    text =
      text.slice(
        0,
        -1
      );

    sel.text(
      text + "…"
    );
  }

  return sel.text();
}