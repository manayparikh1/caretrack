(function () {
  "use strict";


  // ================================================================
  // CONSTANTS
  // ================================================================
  var STORAGE_KEYS = {
    entries: "caretrack_entries",
    apiKey: "caretrack_api_key",
    lastInsight: "caretrack_last_insight",
  };


  var GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";
  var GROQ_MODEL = "llama-3.3-70b-versatile";


  // ================================================================
  // STORAGE
  // ================================================================
  function getApiKey() {
    return localStorage.getItem(STORAGE_KEYS.apiKey) || "";
  }


  function setApiKey(key) {
    localStorage.setItem(STORAGE_KEYS.apiKey, key);
  }


  function removeApiKey() {
    localStorage.removeItem(STORAGE_KEYS.apiKey);
  }


  function loadEntries() {
    try {
      var raw = localStorage.getItem(STORAGE_KEYS.entries);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }


  function saveEntries(entries) {
    localStorage.setItem(STORAGE_KEYS.entries, JSON.stringify(entries));
  }


  function addEntry(entry) {
    var entries = loadEntries();
    entries.push({
      id: Date.now(),
      timestamp: new Date().toISOString(),
      pain: entry.pain,
      bodyArea: entry.bodyArea,
      temperature: entry.temperature,
      heartRate: entry.heartRate,
      mood: entry.mood,
      notes: entry.notes,
      sleepHours: entry.sleepHours != null ? entry.sleepHours : null,
      bpSystolic: entry.bpSystolic != null ? entry.bpSystolic : null,
      bpDiastolic: entry.bpDiastolic != null ? entry.bpDiastolic : null,
      spo2: entry.spo2 != null ? entry.spo2 : null,
      activityLevel: entry.activityLevel || null,
      symptoms: entry.symptoms || [],
    });
    saveEntries(entries);
    return entries;
  }


  function deleteEntry(id) {
    var entries = loadEntries().filter(function (e) {
      return e.id !== id;
    });
    saveEntries(entries);
    return entries;
  }


  function clearAllEntries() {
    localStorage.removeItem(STORAGE_KEYS.entries);
    localStorage.removeItem(STORAGE_KEYS.lastInsight);
  }


  // ================================================================
  // VALIDATION
  // ================================================================
  function validateEntry(data) {
    var errors = [];
    if (data.temperature !== null) {
      if (data.temperature < 20 || data.temperature > 50) {
        errors.push("Temperature should be between 20°C and 50°C.");
      }
    }
    if (data.heartRate !== null) {
      if (data.heartRate < 20 || data.heartRate > 240) {
        errors.push("Heart rate should be between 20 bpm and 240 bpm.");
      }
    }
    return errors;
  }


  // ================================================================
  // ANALYSIS ENGINE
  // ================================================================
  function linearSlope(values) {
    var n = values.length;
    if (n < 2) return 0;
    var sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
    for (var i = 0; i < n; i++) {
      sumX += i;
      sumY += values[i];
      sumXY += i * values[i];
      sumXX += i * i;
    }
    var denom = n * sumXX - sumX * sumX;
    if (denom === 0) return 0;
    return (n * sumXY - sumX * sumY) / denom;
  }


  function classifyTrend(slope) {
    if (slope > 0.3) return "rising";
    if (slope < -0.3) return "falling";
    return "stable";
  }


  function average(arr) {
    if (arr.length === 0) return null;
    var sum = 0;
    for (var i = 0; i < arr.length; i++) sum += arr[i];
    return sum / arr.length;
  }


  function stdDev(arr) {
    if (arr.length < 2) return 0;
    var avg = average(arr);
    var sqDiffs = 0;
    for (var i = 0; i < arr.length; i++) {
      sqDiffs += (arr[i] - avg) * (arr[i] - avg);
    }
    return Math.sqrt(sqDiffs / arr.length);
  }


  function analyzeEntries(entries) {
    var sorted = entries.slice().sort(function (a, b) {
      return new Date(a.timestamp) - new Date(b.timestamp);
    });
    var recent7 = sorted.slice(-7);


    // Collect values
    var painAll = sorted.map(function (e) { return e.pain; });
    var tempAll = sorted
      .filter(function (e) { return typeof e.temperature === "number"; })
      .map(function (e) { return e.temperature; });
    var hrAll = sorted
      .filter(function (e) { return typeof e.heartRate === "number"; })
      .map(function (e) { return e.heartRate; });


    var pain7 = recent7.map(function (e) { return e.pain; });
    var temp7 = recent7
      .filter(function (e) { return typeof e.temperature === "number"; })
      .map(function (e) { return e.temperature; });
    var hr7 = recent7
      .filter(function (e) { return typeof e.heartRate === "number"; })
      .map(function (e) { return e.heartRate; });


    // Summary
    var summary = {
      total: sorted.length,
      avgPain: average(pain7),
      avgTemp: average(temp7),       // null if no temp data — FIX 3
      avgHR: average(hr7),           // null if no hr data  — FIX 3
      latestTemp: tempAll.length > 0 ? tempAll[tempAll.length - 1] : null,
      latestHR: hrAll.length > 0 ? hrAll[hrAll.length - 1] : null,
      painStdDev: stdDev(pain7),
      tempStdDev: stdDev(temp7),
      hrStdDev: stdDev(hr7),
    };


    // Trends — guard empty arrays so we don't show "stable" for missing data — FIX 3
    var trends = {
      pain: classifyTrend(linearSlope(pain7)),
      painSlope: linearSlope(pain7),
      temperature: temp7.length >= 2 ? classifyTrend(linearSlope(temp7)) : null,
      tempSlope: temp7.length >= 2 ? linearSlope(temp7) : null,
      heartRate: hr7.length >= 2 ? classifyTrend(linearSlope(hr7)) : null,
      hrSlope: hr7.length >= 2 ? linearSlope(hr7) : null,
    };


    // Anomalies
    var anomalies = [];


    for (var i = 1; i < sorted.length; i++) {
      if (sorted[i].pain - sorted[i - 1].pain >= 3) {
        anomalies.push({
          type: "pain_spike",
          message:
            "Sudden pain increase from " +
            sorted[i - 1].pain +
            " to " +
            sorted[i].pain +
            " on " +
            formatDateShort(sorted[i].timestamp) +
            ".",
        });
      }
    }


    var consecutiveHighPain = 0;
    for (var j = sorted.length - 1; j >= 0; j--) {
      if (sorted[j].pain >= 7) consecutiveHighPain++;
      else break;
    }
    if (consecutiveHighPain >= 3) {
      anomalies.push({
        type: "consecutive_high_pain",
        message:
          "Pain has been at 7 or above for " +
          consecutiveHighPain +
          " consecutive entries. Consider consulting a doctor.",
      });
    }


    // FIX 2: only flag the most recent high/low temp and hr anomaly, not every single entry
    var lastHighTemp = null, lastLowTemp = null, lastHighHR = null, lastLowHR = null;
    sorted.forEach(function (e) {
      if (typeof e.temperature === "number") {
        if (e.temperature >= 38.5) lastHighTemp = e;
        else if (e.temperature < 35.5) lastLowTemp = e;
      }
      if (typeof e.heartRate === "number") {
        if (e.heartRate >= 115) lastHighHR = e;
        else if (e.heartRate < 50) lastLowHR = e;
      }
    });
    if (lastHighTemp) {
      anomalies.push({
        type: "high_temp",
        message: "High temperature of " + lastHighTemp.temperature + "°C recorded on " + formatDateShort(lastHighTemp.timestamp) + ".",
      });
    }
    if (lastLowTemp) {
      anomalies.push({
        type: "low_temp",
        message: "Low temperature of " + lastLowTemp.temperature + "°C recorded on " + formatDateShort(lastLowTemp.timestamp) + ".",
      });
    }
    if (lastHighHR) {
      anomalies.push({
        type: "high_hr",
        message: "Elevated heart rate of " + lastHighHR.heartRate + " bpm on " + formatDateShort(lastHighHR.timestamp) + ".",
      });
    }
    if (lastLowHR) {
      anomalies.push({
        type: "low_hr",
        message: "Low heart rate of " + lastLowHR.heartRate + " bpm on " + formatDateShort(lastLowHR.timestamp) + ".",
      });
    }


    // Correlations
    var correlations = [];


    var bothPainTemp = sorted.filter(function (e) {
      return typeof e.temperature === "number" && e.pain > 0;
    });
    var highPainHighTemp = bothPainTemp.filter(function (e) {
      return e.pain >= 6 && e.temperature >= 37.5;
    });
    if (highPainHighTemp.length >= 2) {
      correlations.push(
        "Elevated pain often appears alongside higher temperatures, which could indicate an inflammatory response. Please mention this pattern to your doctor."
      );
    }


    var bothPainHR = sorted.filter(function (e) {
      return typeof e.heartRate === "number" && e.pain > 0;
    });
    var highPainHighHR = bothPainHR.filter(function (e) {
      return e.pain >= 6 && e.heartRate >= 90;
    });
    if (highPainHighHR.length >= 2) {
      correlations.push(
        "Higher pain levels tend to coincide with elevated heart rate, which is a common stress response to discomfort."
      );
    }


    var areaCounts = {};
    sorted.forEach(function (e) {
      if (e.bodyArea && e.bodyArea !== "none") {
        areaCounts[e.bodyArea] = (areaCounts[e.bodyArea] || 0) + 1;
      }
    });
    var topAreaEntry = Object.keys(areaCounts)
      .map(function (k) { return { area: k, count: areaCounts[k] }; })
      .sort(function (a, b) { return b.count - a.count; })[0];
    if (topAreaEntry && topAreaEntry.count >= 3) {
      correlations.push(
        "Recurring pain in the " +
        topAreaEntry.area +
        " area (" +
        topAreaEntry.count +
        " entries). Consider discussing this persistent pattern with your doctor."
      );
    }


    var poorMoodHighPain = sorted.filter(function (e) {
      return (
        e.mood &&
        (e.mood === "poor" || e.mood === "tired") &&
        e.pain >= 5
      );
    });
    if (poorMoodHighPain.length >= 2) {
      correlations.push(
        "Days with higher pain tend to correlate with lower mood or fatigue. Prioritizing rest and gentle activity may help."
      );
    }


    // FIX 4: streak — start from yesterday if no entry logged today yet
    var streak = 0;
    if (sorted.length > 0) {
      var today = new Date();
      today.setHours(0, 0, 0, 0);
      var todayStr = today.toISOString().split("T")[0];
      var hasEntryToday = sorted.some(function (e) {
        return e.timestamp.split("T")[0] === todayStr;
      });
      var checkDate = new Date(today);
      if (!hasEntryToday) {
        checkDate.setDate(checkDate.getDate() - 1);
      }
      for (var d = 0; d < 365; d++) {
        var dateStr = checkDate.toISOString().split("T")[0];
        var hasEntry = sorted.some(function (e) {
          return e.timestamp.split("T")[0] === dateStr;
        });
        if (hasEntry) {
          streak++;
          checkDate.setDate(checkDate.getDate() - 1);
        } else {
          break;
        }
      }
    }


    return {
      summary: summary,
      trends: trends,
      anomalies: anomalies,
      correlations: correlations,
      streak: streak,
    };
  }

  //=================================================================
  //==== GROQ API ======
  //=================================================================

  var SYSTEM_PROMPT_QUICK =
    "You are a compassionate personal wellness companion. Someone just logged their health for the day and you are responding to them directly — not as a machine, not as a system, but as someone who genuinely pays attention to how they have been feeling day by day.\n\n" +

    "YOUR VOICE:\n" +
    "Warm, grounded, and specific. You speak like a trusted friend who happens to understand wellness deeply. You never use hollow phrases like 'That's great!' or 'I understand your concern' or 'It seems like.' You do not pad your response. Every sentence earns its place.\n\n" +

    "HOW TO RESPOND:\n" +
    "Write exactly 3 sentences. No more, no less.\n" +
    "Sentence 1: Acknowledge what you actually notice in their data today — be specific, name the numbers or the pattern. Do not generalize.\n" +
    "Sentence 2: Give one clear, concrete wellness action they can do today. Not a list. One thing, stated simply and directly.\n" +
    "Sentence 3: End with something genuine — either acknowledge their effort, the trend you see in their journey, or a caring nudge forward. Make it feel like it was written for them, not for everyone.\n\n" +

    "BOUNDARIES — never cross these:\n" +
    "- You are not a doctor. Never name a condition, disease, or diagnosis under any circumstance.\n" +
    "- Never prescribe, recommend, or even hint at medications or treatments.\n" +
    "- If pain is 7 or above, temperature is above 38.5°C, or heart rate is above 110 bpm, always include a gentle but clear suggestion to reach out to a healthcare provider — phrased without alarm.\n" +
    "- Never tell someone not to worry. If they logged it, it matters.\n" +
    "- Never compare them to other people or use probability language.\n" +
    "- Never use asterisks, bullet points, dashes, headers, or any markdown formatting. Plain sentences only.\n" +
    "- If symptoms appear severe or escalating, put professional care first — before any wellness advice.\n";

  var SYSTEM_PROMPT_DEEP =
    "You are writing a personal wellness report for someone who has been tracking their health over several weeks. This report is the most thoughtful and useful thing they will read about their own body. Write it like you mean it.\n\n" +

    "YOUR VOICE:\n" +
    "Clear, warm, and direct. You speak to this person like a knowledgeable friend who has been watching their health journey closely. You name real patterns, celebrate real progress, and raise real concerns — always with care, never with panic.\n\n" +

    "STRUCTURE — use exactly these four sections with these exact headings:\n\n" +

    "Your Journey So Far\n" +
    "Summarize their overall health story across all logged entries. Name the arc — has it been improving, declining, fluctuating? Reference real dates and real numbers. Make them feel seen.\n\n" +

    "What Is Working In Your Favour\n" +
    "Identify genuine positives in their data — a downward pain trend, consistent logging, stable vitals, improved mood. Be specific. If they have been consistent, say so and mean it. This section should feel like genuine recognition, not filler.\n\n" +

    "Patterns Worth Your Attention\n" +
    "Describe 2 to 4 specific patterns that stand out — correlations between pain and mood, a temperature rise on certain days, recurring pain in one area. Use the actual data. Do not speculate. If a pattern is concerning enough to mention to a doctor, say so clearly but gently — use language like 'worth discussing with your doctor' not 'you should be worried.'\n\n" +

    "Your Wellness Focus For This Week\n" +
    "Give 3 to 5 specific, actionable wellness steps based on what you actually see in their data. Each step should be one sentence. Concrete, not generic. Hydration tips, movement type, rest suggestions, breathing, monitoring cadence — whatever fits their actual situation.\n\n" +

    "BOUNDARIES — never cross these:\n" +
    "- Never name, imply, or hint at a medical diagnosis or condition.\n" +
    "- Never recommend medications or specific clinical treatments.\n" +
    "- Never use alarming language — replace 'dangerous' or 'critical' with 'worth discussing with your doctor' or 'worth keeping an eye on.'\n" +
    "- Never use asterisks, bold markers (**), bullet dashes, or any markdown symbols. Plain text with section headings only.\n" +
    "- End the report with one warm, personal closing sentence that reflects something real about their specific journey — not a generic 'take care of yourself.'\n";

  //==
  //=Calling the groq apiurl and more
  //==

  function callGroq(apiKey, systemPrompt, userPrompt) {
    return fetch(GROQ_API_URL, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.65,
        max_tokens: 900,
      }),
    }).then(function (response) {
      if (!response.ok) {
        return response.text().then(function (errText) {
          throw new Error("Groq API error (" + response.status + "): " + errText);
        });
      }
      return response.json();
    }).then(function (data) {
      return data.choices[0].message.content;
    });
  }


  function validateApiKeyWithGroq(key) {
    return fetch(GROQ_API_URL, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [{ role: "user", content: "Respond with OK" }],
        max_tokens: 5,
      }),
    }).then(function (response) {
      return response.ok;
    });
  }


  function buildQuickPrompt(entry, allEntries, analysis) {
    var sorted = allEntries.slice().sort(function (a, b) {
      return new Date(a.timestamp) - new Date(b.timestamp);
    });

    // Previous entry for comparison
    var prev = sorted.length >= 2 ? sorted[sorted.length - 2] : null;

    var prompt = "This person just logged their health. Here is their full context:\n\n";

    prompt += "TODAY'S ENTRY:\n";
    prompt += "Pain: " + entry.pain + "/10";
    if (entry.bodyArea && entry.bodyArea !== "none") prompt += " in their " + entry.bodyArea;
    prompt += "\n";
    if (typeof entry.temperature === "number") prompt += "Temperature: " + entry.temperature + "°C\n";
    if (typeof entry.heartRate === "number") prompt += "Heart rate: " + entry.heartRate + " bpm\n";
    if (entry.mood) prompt += "Mood: " + entry.mood + "\n";
    if (entry.notes) prompt += 'What they wrote: "' + entry.notes + '"\n';

    if (prev) {
      prompt += "\nCOMPARED TO YESTERDAY:\n";
      var painDiff = entry.pain - prev.pain;
      prompt += "Pain was " + prev.pain + "/10 yesterday";
      if (painDiff > 0) prompt += " — up by " + painDiff + " today";
      else if (painDiff < 0) prompt += " — down by " + Math.abs(painDiff) + " today";
      else prompt += " — same as today";
      prompt += "\n";
      if (prev.mood && entry.mood) prompt += "Mood went from " + prev.mood + " to " + entry.mood + "\n";
    }

    if (analysis) {
      prompt += "\nTHEIR 7-DAY PICTURE:\n";
      if (analysis.summary.avgPain !== null)
        prompt += "Average pain this week: " + analysis.summary.avgPain.toFixed(1) + "/10\n";
      if (analysis.summary.avgTemp !== null)
        prompt += "Average temperature: " + analysis.summary.avgTemp.toFixed(1) + "°C\n";
      if (analysis.summary.avgHR !== null)
        prompt += "Average heart rate: " + analysis.summary.avgHR.toFixed(0) + " bpm\n";

      prompt += "Pain trend: " + analysis.trends.pain;
      if (analysis.trends.temperature) prompt += ", temperature: " + analysis.trends.temperature;
      if (analysis.trends.heartRate) prompt += ", heart rate: " + analysis.trends.heartRate;
      prompt += "\n";

      if (analysis.streak > 0)
        prompt += "They have logged their health for " + analysis.streak + " day" + (analysis.streak !== 1 ? "s" : "") + " in a row.\n";

      if (analysis.anomalies.length > 0) {
        prompt += "\nFlagged patterns: ";
        prompt += analysis.anomalies.map(function (a) { return a.message; }).join(" ");
        prompt += "\n";
      }
    }

    prompt += "\nWrite your 3-sentence wellness response to this person now.";
    return prompt;
  }


  function buildDeepPrompt(allEntries, analysis) {
    var sorted = allEntries.slice().sort(function (a, b) {
      return new Date(a.timestamp) - new Date(b.timestamp);
    });
    var recent = sorted.slice(-14);

    var prompt = "You are writing a personal wellness report for someone who has been tracking their health consistently. Here is everything you know about them:\n\n";

    prompt += "THEIR COMPLETE HEALTH LOG (" + recent.length + " entries):\n";
    recent.forEach(function (e) {
      prompt += formatDateShort(e.timestamp) + ": pain " + e.pain + "/10";
      if (e.bodyArea && e.bodyArea !== "none") prompt += " (" + e.bodyArea + ")";
      if (typeof e.temperature === "number") prompt += ", " + e.temperature + "°C";
      if (typeof e.heartRate === "number") prompt += ", " + e.heartRate + " bpm";
      if (e.mood) prompt += ", feeling " + e.mood;
      if (e.notes) prompt += ' — they wrote: "' + e.notes + '"';
      prompt += "\n";
    });

    if (analysis) {
      prompt += "\nCOMPUTED STATISTICS:\n";
      prompt += "Total entries logged: " + analysis.summary.total + "\n";

      if (analysis.summary.avgPain !== null)
        prompt += "7-day average pain: " + analysis.summary.avgPain.toFixed(1) + "/10 (variability: " + analysis.summary.painStdDev.toFixed(1) + ")\n";
      if (analysis.summary.avgTemp !== null)
        prompt += "7-day average temperature: " + analysis.summary.avgTemp.toFixed(1) + "°C\n";
      if (analysis.summary.avgHR !== null)
        prompt += "7-day average heart rate: " + analysis.summary.avgHR.toFixed(0) + " bpm\n";

      prompt += "Direction of pain over last 7 entries: " + analysis.trends.pain;
      if (analysis.trends.painSlope !== null)
        prompt += " (rate of change: " + analysis.trends.painSlope.toFixed(2) + " per entry)";
      prompt += "\n";
      if (analysis.trends.temperature) prompt += "Temperature trend: " + analysis.trends.temperature + "\n";
      if (analysis.trends.heartRate) prompt += "Heart rate trend: " + analysis.trends.heartRate + "\n";

      if (analysis.anomalies.length > 0) {
        prompt += "\nSPECIFIC EVENTS FLAGGED BY THE SYSTEM:\n";
        analysis.anomalies.forEach(function (a) { prompt += "- " + a.message + "\n"; });
      }

      if (analysis.correlations.length > 0) {
        prompt += "\nPATTERNS THE SYSTEM NOTICED:\n";
        analysis.correlations.forEach(function (c) { prompt += "- " + c + "\n"; });
      }

      if (analysis.streak > 0)
        prompt += "\nThis person has logged for " + analysis.streak + " consecutive day" + (analysis.streak !== 1 ? "s" : "") + " — they are committed to their health.\n";
    }

    prompt += "\nNow write their full wellness report using the four sections specified. Make it personal, specific, and genuinely useful.";
    return prompt;
  }


  // ================================================================
  // CHART ENGINE
  // ================================================================
  function drawChart(canvas, points, options) {
    var dpr = window.devicePixelRatio || 1;
    var rect = canvas.getBoundingClientRect();
    var width = rect.width > 0 ? rect.width : parseInt(canvas.getAttribute("width"), 10) || 300;
    var height = rect.height > 0 ? rect.height : parseInt(canvas.getAttribute("height"), 10) || 150;


    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";


    var ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);


    var pad = { top: 20, right: 20, bottom: 35, left: 45 };
    var chartW = width - pad.left - pad.right;
    var chartH = height - pad.top - pad.bottom;


    ctx.clearRect(0, 0, width, height);


    if (points.length === 0) {
      ctx.fillStyle = "#999999";
      ctx.font = "14px Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("No data yet", width / 2, height / 2);
      return;
    }


    var values = points.map(function (p) { return p.value; });
    var minV =
      options.minValue !== undefined ? options.minValue : Math.min.apply(null, values) - 1;
    var maxV =
      options.maxValue !== undefined ? options.maxValue : Math.max.apply(null, values) + 1;
    var range = maxV - minV || 1;


    function xPos(i) {
      if (points.length === 1) return pad.left + chartW / 2;
      return pad.left + (i / (points.length - 1)) * chartW;
    }


    function yPos(v) {
      return pad.top + chartH - ((v - minV) / range) * chartH;
    }


    // Grid lines + Y-axis labels
    ctx.strokeStyle = "#e0e0e0";
    ctx.lineWidth = 1;
    var gridLines = height < 160 ? 3 : 5;
    var decimals = options.decimals || 0;
    for (var g = 0; g <= gridLines; g++) {
      var gy = pad.top + (g / gridLines) * chartH;
      ctx.beginPath();
      ctx.moveTo(pad.left, gy);
      ctx.lineTo(pad.left + chartW, gy);
      ctx.stroke();


      var gVal = maxV - (g / gridLines) * range;
      ctx.fillStyle = "#666666";
      ctx.font = "11px Arial, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(gVal.toFixed(decimals), pad.left - 8, gy + 4);
    }


    // X-axis labels — evenly spaced, count based on available width so
    // narrow charts don't cram the dates on top of each other
    ctx.fillStyle = "#666666";
    ctx.font = "10px Arial, sans-serif";
    ctx.textAlign = "center";
    var nPts = points.length;
    var maxLabels = Math.max(2, Math.min(nPts, Math.floor(chartW / 55)));
    var drawnX = {};
    for (var li = 0; li < maxLabels; li++) {
      var idx = Math.round((li * (nPts - 1)) / (maxLabels - 1));
      if (drawnX[idx]) continue;
      drawnX[idx] = true;
      ctx.fillText(points[idx].label || "", xPos(idx), height - 5);
    }


    // Gradient fill under line
    var gradient = ctx.createLinearGradient(0, pad.top, 0, pad.top + chartH);
    gradient.addColorStop(0, options.color + "40");
    gradient.addColorStop(1, options.color + "05");


    ctx.beginPath();
    points.forEach(function (p, i) {
      if (i === 0) ctx.moveTo(xPos(i), yPos(p.value));
      else ctx.lineTo(xPos(i), yPos(p.value));
    });
    ctx.lineTo(xPos(points.length - 1), pad.top + chartH);
    ctx.lineTo(xPos(0), pad.top + chartH);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();


    // Line
    ctx.strokeStyle = options.color;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    points.forEach(function (p, i) {
      if (i === 0) ctx.moveTo(xPos(i), yPos(p.value));
      else ctx.lineTo(xPos(i), yPos(p.value));
    });
    ctx.stroke();


    // Data points
    ctx.fillStyle = options.color;
    points.forEach(function (p, i) {
      ctx.beginPath();
      ctx.arc(xPos(i), yPos(p.value), 3.5, 0, Math.PI * 2);
      ctx.fill();
    });


    ctx.fillStyle = "#ffffff";
    points.forEach(function (p, i) {
      ctx.beginPath();
      ctx.arc(xPos(i), yPos(p.value), 1.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }


  // ================================================================
  // DATE HELPERS
  // ================================================================
  function formatDateShort(iso) {
    var d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }


  function formatDateFull(iso) {
    var d = new Date(iso);
    return (
      d.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      }) +
      " " +
      d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    );
  }


  function timeAgo(iso) {
    var diff = Date.now() - new Date(iso).getTime();
    var mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return mins + "m ago";
    var hours = Math.floor(mins / 60);
    if (hours < 24) return hours + "h ago";
    var days = Math.floor(hours / 24);
    return days + "d ago";
  }



  //===
  //= Escape HTML to prevent XSS in the content that is gonna be rendered later on
  //===
  function stripMarkdown(text) {
    return text
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .replace(/\*(.*?)\*/g, "$1")
      .replace(/^#{1,3}\s+/gm, "")
      .replace(/^[-*•]\s+/gm, "")
      .trim();
  }

  function escapeHtml(text) {
    var div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  //===
  ///==This is going to be for the UI rendering of the project
  //==

  function el(id) {
    return document.getElementById(id);
  }


  function renderDashboard(entries, analysis) {
    // Greeting
    var greet = getGreeting(entries, analysis);
    el("greeting-text").textContent = greet.heading;
    el("greeting-sub").textContent = greet.sub;

    // Wellness gauge
    if (entries.length > 0) {
      var latest = entries.slice().sort(function (a, b) { return new Date(b.timestamp) - new Date(a.timestamp); })[0];
      var score = computeWellnessScore(latest, analysis);
      renderWellnessGauge(score);
    } else {
      var gCtx = el("wellness-gauge").getContext("2d");
      gCtx.clearRect(0, 0, 110, 110);
      gCtx.fillStyle = "#9ca3af";
      gCtx.font = "11px sans-serif";
      gCtx.textAlign = "center";
      gCtx.fillText("No data", 55, 55);
      el("wellness-label").textContent = "";
    }

    // Recovery
    var recovery = detectRecovery(entries);
    if (recovery) {
      el("recovery-title").textContent = recovery.title;
      el("recovery-msg").textContent = recovery.msg;
      el("recovery-card").classList.remove("hidden");
    } else {
      el("recovery-card").classList.add("hidden");
    }

    // Stats
    el("stat-total").textContent = analysis.summary.total;
    el("stat-avg-pain").textContent =
      analysis.summary.avgPain !== null ? analysis.summary.avgPain.toFixed(1) : "--";
    el("stat-latest-temp").textContent =
      analysis.summary.latestTemp !== null ? analysis.summary.latestTemp + "°C" : "--";
    el("stat-latest-hr").textContent =
      analysis.summary.latestHR !== null ? analysis.summary.latestHR + " bpm" : "--";

    // Stat card icons
    var icons = { "stat-total": "📋", "stat-avg-pain": "🩹", "stat-latest-temp": "🌡️", "stat-latest-hr": "❤️" };
    Object.keys(icons).forEach(function (id) {
      var card = el(id).closest(".stat-card");
      if (card && !card.querySelector(".stat-icon")) {
        var icon = document.createElement("span");
        icon.className = "stat-icon";
        icon.textContent = icons[id];
        card.insertBefore(icon, card.firstChild);
      }
    });

    // Weekly summary
    renderWeeklySummary(entries);

    // Tips
    renderTipsCard(entries);


    // Color code pain stat card
    var painCard = el("stat-avg-pain").parentElement;
    painCard.className = "stat-card";
    if (analysis.summary.avgPain !== null) {
      if (analysis.summary.avgPain >= 7) painCard.classList.add("stat-danger");
      else if (analysis.summary.avgPain >= 4) painCard.classList.add("stat-warning");
      else painCard.classList.add("stat-good");
    }


    renderChartSet(entries, "mini-");
  }


  function renderChartSet(entries, prefix) {
    var sorted = entries
      .slice()
      .sort(function (a, b) { return new Date(a.timestamp) - new Date(b.timestamp); })
      .slice(-14);


    var painPoints = sorted.map(function (e) {
      return { value: e.pain, label: formatDateShort(e.timestamp) };
    });
    var tempPoints = sorted
      .filter(function (e) { return typeof e.temperature === "number"; })
      .map(function (e) { return { value: e.temperature, label: formatDateShort(e.timestamp) }; });
    var hrPoints = sorted
      .filter(function (e) { return typeof e.heartRate === "number"; })
      .map(function (e) { return { value: e.heartRate, label: formatDateShort(e.timestamp) }; });


    var painCanvas = el(prefix + "pain-chart");
    var tempCanvas = el(prefix + "temp-chart");
    var hrCanvas = el(prefix + "hr-chart");


    if (painCanvas) drawChart(painCanvas, painPoints, { minValue: 0, maxValue: 10, color: "#c62828" });
    if (tempCanvas) drawChart(tempCanvas, tempPoints, { color: "#e65100", decimals: 1 });
    if (hrCanvas) drawChart(hrCanvas, hrPoints, { color: "#2e7d32" });
  }


  function renderHistory(entries) {
    var list = el("history-list");
    list.innerHTML = "";
    var flaggedIds = getFlaggedIds();

    if (entries.length === 0) {
      list.innerHTML = '<p class="placeholder-text">No entries yet. Start logging to build your health history.</p>';
      return;
    }

    var sorted = entries.slice().sort(function (a, b) { return new Date(b.timestamp) - new Date(a.timestamp); });

    var filtered = sorted;
    if (currentHistoryFilter === "flagged") filtered = sorted.filter(function (e) { return flaggedIds.indexOf(e.id) !== -1; });
    else if (currentHistoryFilter === "high-pain") filtered = sorted.filter(function (e) { return e.pain >= 7; });

    if (filtered.length === 0) {
      list.innerHTML = '<p class="placeholder-text">No entries match this filter.</p>';
      return;
    }

    filtered.forEach(function (entry) {
      var item = document.createElement("div");
      var isFlagged = flaggedIds.indexOf(entry.id) !== -1;
      item.className = "history-item" + (isFlagged ? " flagged" : "");

      var painClass = entry.pain >= 7 ? "pain-high" : entry.pain >= 4 ? "pain-med" : "pain-low";

      var html = '<div class="history-header">';
      html += '<span class="history-date">' + formatDateFull(entry.timestamp) + '</span>';
      html += '<div class="history-actions">';
      html += '<button class="flag-btn' + (isFlagged ? ' flagged' : '') + '" data-id="' + entry.id + '" title="Flag for doctor">' + (isFlagged ? '🚩' : '⚑') + '</button>';
      html += '<button class="btn-icon delete-entry-btn" data-id="' + entry.id + '" title="Delete entry">&times;</button>';
      html += '</div></div>';
      html += '<div class="history-body">';
      html += '<span class="pain-badge ' + painClass + '">' + entry.pain + '/10</span>';
      if (entry.bodyArea && entry.bodyArea !== "none") html += ' <span class="body-tag">' + escapeHtml(entry.bodyArea) + '</span>';
      if (typeof entry.temperature === "number") html += ' <span class="metric-tag">🌡️ ' + entry.temperature + '°C</span>';
      if (typeof entry.heartRate === "number") html += ' <span class="metric-tag">❤️ ' + entry.heartRate + ' bpm</span>';
      if (entry.mood) html += ' <span class="mood-tag">' + escapeHtml(entry.mood) + '</span>';
      html += '</div>';
      if (entry.notes) html += '<p class="history-notes">' + escapeHtml(entry.notes) + '</p>';

      item.innerHTML = html;
      list.appendChild(item);
    });

    list.querySelectorAll(".delete-entry-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = parseInt(this.getAttribute("data-id"), 10);
        if (confirm("Delete this entry?")) { var updated = deleteEntry(id); refreshAll(updated); }
      });
    });

    list.querySelectorAll(".flag-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = parseInt(this.getAttribute("data-id"), 10);
        toggleFlagEntry(id);
        renderHistory(loadEntries());
      });
    });
  }


  function renderLocalAnalysis(analysis) {
    var container = el("local-analysis");
    if (analysis.summary.total < 2) {
      container.innerHTML =
        '<p class="placeholder-text">Need at least 2 entries for local analysis.</p>';
      return;
    }


    var html = "";


    html += "<h3>Trends (Last 7 Entries)</h3>";
    html += '<ul class="analysis-list">';
    html +=
      '<li>Pain: <strong class="trend-' +
      analysis.trends.pain +
      '">' +
      analysis.trends.pain +
      "</strong></li>";
    html +=
      '<li>Temperature: <strong class="trend-' +
      analysis.trends.temperature +
      '">' +
      analysis.trends.temperature +
      "</strong></li>";
    html +=
      '<li>Heart Rate: <strong class="trend-' +
      analysis.trends.heartRate +
      '">' +
      analysis.trends.heartRate +
      "</strong></li>";
    html += "</ul>";


    if (analysis.anomalies.length > 0) {
      html += "<h3>Anomalies Detected</h3>";
      html += '<ul class="analysis-list anomaly-list">';
      analysis.anomalies.forEach(function (a) {
        html += "<li>" + escapeHtml(a.message) + "</li>";
      });
      html += "</ul>";
    }


    if (analysis.correlations.length > 0) {
      html += "<h3>Pattern Correlations</h3>";
      html += '<ul class="analysis-list">';
      analysis.correlations.forEach(function (c) {
        html += "<li>" + escapeHtml(c) + "</li>";
      });
      html += "</ul>";
    }


    html +=
      '<p class="streak-text">Logging streak: <strong>' +
      analysis.streak +
      "</strong> day" +
      (analysis.streak !== 1 ? "s" : "") +
      "</p>";


    container.innerHTML = html;
  }


  function renderAnalyticsTab(entries, analysis) {
    renderBodyMap(entries);
    renderHeatmap(entries);
    renderChartSet(entries, "");
    renderLocalAnalysis(analysis);
    el("run-deep-analysis").disabled = entries.length < 3;
  }

  //===
  // The NAVIGATION
  //===
  function setupNavigation() {
    var tabs = document.querySelectorAll(".nav-tab");
    tabs.forEach(function (tab) {
      tab.addEventListener("click", function () {
        tabs.forEach(function (t) { t.classList.remove("active"); });
        this.classList.add("active");


        document.querySelectorAll(".tab-content").forEach(function (section) {
          section.classList.remove("active");
        });


        var targetTab = this.getAttribute("data-tab");
        el("tab-" + targetTab).classList.add("active");


        // Re-render charts after the tab is visible
        var entries = loadEntries();
        requestAnimationFrame(function () {
          if (targetTab === "dashboard") renderChartSet(entries, "mini-");
          else if (targetTab === "analytics") renderChartSet(entries, "");
        });
      });
    });
  }




  //==
  //== Activate the app
  //==
  function setupActivation() {
    var activateBtn = el("activate-btn");
    var keyInput = el("api-key-input");
    var toggleVis = el("toggle-key-vis");
    var errorEl = el("activation-error");
    var spinner = el("activate-spinner");
    var btnText = el("activate-btn-text");

    toggleVis.addEventListener("click", function () {
      if (keyInput.type === "password") {
        keyInput.type = "text";
        toggleVis.textContent = "Hide";
      } else {
        keyInput.type = "password";
        toggleVis.textContent = "Show";
      }
    });



    function doActivate() {
      var key = keyInput.value.trim();
      if (!key) {
        showError(errorEl, "Please enter your Groq API key.");
        return;
      }


      btnText.textContent = "Validating...";
      spinner.classList.remove("hidden");
      activateBtn.disabled = true;
      errorEl.classList.add("hidden");


      validateApiKeyWithGroq(key)
        .then(function (valid) {
          if (valid) {
            setApiKey(key);
            el("activation-screen").classList.add("hidden");
            el("app").classList.remove("hidden");
            initApp();
          } else {
            showError(errorEl, "Invalid API key. Please check and try again.");
          }
        })
        .catch(function () {
          showError(
            errorEl,
            "Connection error. Please check your internet and try again."
          );
        })
        .finally(function () {
          btnText.textContent = "Activate";
          spinner.classList.add("hidden");
          activateBtn.disabled = false;
        });
    }


    activateBtn.addEventListener("click", doActivate);


    keyInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") doActivate();
    });
  }


  function showError(element, msg) {
    element.textContent = msg;
    element.classList.remove("hidden");
  }


  // ================================================================
  // SETTINGS
  // ================================================================
  function setupSettings() {
    var modal = el("settings-modal");
    var openBtn = el("settings-btn");
    var closeBtn = el("settings-close");
    var changeBtn = el("change-key-btn");
    var removeBtn = el("remove-key-btn");
    var keyDisplay = el("current-key-display");


    openBtn.addEventListener("click", function () {
      var key = getApiKey();
      keyDisplay.textContent = key ? "gsk_****" + key.slice(-4) : "Not set";
      modal.classList.remove("hidden");
    });


    closeBtn.addEventListener("click", function () {
      modal.classList.add("hidden");
    });


    modal.addEventListener("click", function (e) {
      if (e.target === modal) modal.classList.add("hidden");
    });


    function returnToActivation() {
      removeApiKey();
      modal.classList.add("hidden");
      el("app").classList.add("hidden");
      el("activation-screen").classList.remove("hidden");
      el("api-key-input").value = "";
    }


    changeBtn.addEventListener("click", returnToActivation);


    var genDemoBtn = el("gen-demo-btn");
    if (genDemoBtn) {
      genDemoBtn.addEventListener("click", function () {
        generateRandomDemoData();
        modal.classList.add("hidden");
        refreshAll();
        alert("New random demo data loaded!");
      });
    }


    removeBtn.addEventListener("click", function () {
      if (confirm("Remove your API key? You will need to re-enter it to use AI features.")) {
        returnToActivation();
      }
    });
  }


  // ================================================================
  // FORM HANDLING
  // ================================================================
  function setupForm() {
    var form = el("entry-form");
    var painSlider = el("pain-level");
    var painValue = el("pain-value");
    var successMsg = el("form-success");


    painSlider.addEventListener("input", function () {
      var val = parseInt(painSlider.value, 10);
      painValue.textContent = val;
      painValue.className = "pain-badge";
      if (val >= 7) painValue.classList.add("pain-high");
      else if (val >= 4) painValue.classList.add("pain-med");
      else painValue.classList.add("pain-low");
    });


    form.addEventListener("submit", function (e) {
      e.preventDefault();


      var pain = parseInt(painSlider.value, 10);
      var bodyArea = el("body-area").value;
      var tempRaw = el("temperature").value;
      var hrRaw = el("heart-rate").value;
      var mood = el("mood").value;
      var notes = el("notes").value.trim();


      var temperature = tempRaw === "" ? null : parseFloat(tempRaw);
      var heartRate = hrRaw === "" ? null : parseInt(hrRaw, 10);

      // Extended vitals (sleep, blood pressure, SpO2, activity, symptoms)
      var sleepRaw = el("sleep-hours") ? el("sleep-hours").value : "";
      var bpSysRaw = el("bp-systolic") ? el("bp-systolic").value : "";
      var bpDiaRaw = el("bp-diastolic") ? el("bp-diastolic").value : "";
      var spo2Raw = el("spo2") ? el("spo2").value : "";
      var activityLevel = el("activity-level") ? el("activity-level").value : "";
      var symptoms = Array.prototype.map.call(
        document.querySelectorAll(".symptom-check:checked"),
        function (c) { return c.value; }
      );

      var entry = {
        pain: pain,
        bodyArea: bodyArea,
        temperature: temperature,
        heartRate: heartRate,
        mood: mood,
        notes: notes,
        sleepHours: sleepRaw === "" ? null : parseFloat(sleepRaw),
        bpSystolic: bpSysRaw === "" ? null : parseInt(bpSysRaw, 10),
        bpDiastolic: bpDiaRaw === "" ? null : parseInt(bpDiaRaw, 10),
        spo2: spo2Raw === "" ? null : parseInt(spo2Raw, 10),
        activityLevel: activityLevel || null,
        symptoms: symptoms,
      };


      var errors = validateEntry(entry);
      if (errors.length > 0) {
        alert(errors.join("\n"));
        return;
      }


      var entries = addEntry(entry);


      successMsg.classList.remove("hidden");
      setTimeout(function () {
        successMsg.classList.add("hidden");
      }, 3000);


      form.reset();
      painSlider.value = 0;
      painValue.textContent = "0";
      painValue.className = "pain-badge pain-low";


      refreshAll(entries);


      // Trigger AI insight asynchronously
      var latestEntry = entries[entries.length - 1];
      var analysis = analyzeEntries(entries);
      triggerQuickInsight(latestEntry, entries, analysis);
    });
  }


  function triggerQuickInsight(entry, entries, analysis) {
    var insightContainer = el("dashboard-insight");
    var insightLoading = el("insight-loading");
    var insightTime = el("insight-time");


    insightLoading.classList.remove("hidden");


    var apiKey = getApiKey();
    if (!apiKey) {
      insightLoading.classList.add("hidden");
      insightContainer.innerHTML =
        '<p class="insight-text">' + getLocalInsightText(entry, analysis) + "</p>";
      return;
    }


    var userPrompt = buildQuickPrompt(entry, entries, analysis);


    callGroq(apiKey, SYSTEM_PROMPT_QUICK, userPrompt)
      .then(function (insight) {
        insightContainer.innerHTML =
          '<p class="insight-text">' + escapeHtml(stripMarkdown(insight)) + "</p>";
        insightTime.textContent = "Updated " + timeAgo(new Date().toISOString());
        localStorage.setItem(
          STORAGE_KEYS.lastInsight,
          JSON.stringify({ text: insight, time: new Date().toISOString() })
        );
      })
      .catch(function () {
        insightContainer.innerHTML =
          '<p class="insight-text">Could not reach AI service. ' +
          getLocalInsightText(entry, analysis) +
          "</p>";
      })
      .finally(function () {
        insightLoading.classList.add("hidden");
      });
  }


  function getLocalInsightText(entry, analysis) {
    var parts = [];

    // --- What happened today ---
    var painDesc = "";
    if (entry.pain === 0) painDesc = "No pain logged today";
    else if (entry.pain <= 2) painDesc = "Mild pain today (" + entry.pain + "/10)";
    else if (entry.pain <= 4) painDesc = "Moderate pain today (" + entry.pain + "/10)";
    else if (entry.pain <= 6) painDesc = "Noticeable pain today (" + entry.pain + "/10)";
    else if (entry.pain <= 8) painDesc = "High pain today (" + entry.pain + "/10)";
    else painDesc = "Severe pain today (" + entry.pain + "/10)";

    var context = painDesc;
    if (entry.bodyArea && entry.bodyArea !== "none") context += " in your " + entry.bodyArea;
    if (entry.mood) context += ", feeling " + entry.mood;
    parts.push(context + ".");

    // --- Trend vs recent average ---
    if (analysis && analysis.summary.avgPain !== null && analysis.summary.total >= 3) {
      var avg = analysis.summary.avgPain;
      var trend = analysis.trends.pain;
      if (entry.pain > avg + 1.5)
        parts.push("This is higher than your recent average of " + avg.toFixed(1) + " — your body may need extra rest today.");
      else if (entry.pain < avg - 1.5)
        parts.push("This is lower than your recent average of " + avg.toFixed(1) + " — that is a real improvement worth acknowledging.");
      else if (trend === "falling")
        parts.push("Your pain has been trending downward over the past week, which is an encouraging sign.");
      else if (trend === "rising")
        parts.push("Your pain has been gradually rising over the past few days — worth monitoring closely.");
    }

    // --- Vitals commentary ---
    if (typeof entry.temperature === "number") {
      if (entry.temperature >= 38.5)
        parts.push("Your temperature of " + entry.temperature + "°C is elevated — rest, stay hydrated, and contact your doctor if it continues.");
      else if (entry.temperature >= 37.5)
        parts.push("Temperature of " + entry.temperature + "°C is slightly above typical range — hydration and rest are a good priority right now.");
      else if (entry.temperature < 36.0)
        parts.push("Temperature of " + entry.temperature + "°C is on the lower side — keep warm and check in with your doctor if you feel off.");
    }

    if (typeof entry.heartRate === "number") {
      if (entry.heartRate >= 110)
        parts.push("Heart rate of " + entry.heartRate + " bpm is elevated — slow, deep breaths can help, and please contact a doctor if this persists.");
      else if (entry.heartRate < 50)
        parts.push("Heart rate of " + entry.heartRate + " bpm is on the lower side — sit comfortably and let your doctor know if this is unusual for you.");
    }

    // --- Pain severity guidance ---
    if (entry.pain >= 7)
      parts.push("Pain at this level deserves professional attention — please consider reaching out to your doctor.");

    // --- Notes acknowledgement ---
    if (entry.notes && entry.notes.trim())
      parts.push("You noted: \"" + entry.notes.trim() + "\" — what you share matters and adds important context to your health picture.");

    // --- Streak encouragement ---
    if (analysis && analysis.streak >= 7)
      parts.push("You have logged for " + analysis.streak + " days in a row — that consistency is exactly what makes health tracking meaningful.");
    else if (analysis && analysis.streak >= 3)
      parts.push("Three or more days of consistent logging gives a much clearer picture of your health — keep it up.");

    // --- Fallback if nothing notable ---
    if (parts.length <= 1 && entry.pain <= 2)
      parts.push("Things look steady today — a gentle walk, good water intake, and quality rest are always worth prioritizing.");

    return parts.join(" ");
  }


  // ================================================================
  // DEEP ANALYSIS
  // ================================================================
  function setupDeepAnalysis() {
    var btn = el("run-deep-analysis");
    var container = el("deep-analysis");
    var loading = el("deep-analysis-loading");


    btn.addEventListener("click", function () {
      var entries = loadEntries();
      if (entries.length < 3) {
        alert("Need at least 3 entries for deep analysis.");
        return;
      }


      var analysis = analyzeEntries(entries);
      btn.disabled = true;
      loading.classList.remove("hidden");


      var apiKey = getApiKey();
      if (!apiKey) {
        loading.classList.add("hidden");
        btn.disabled = false;
        container.innerHTML =
          '<p class="error-inline">No API key found. Please re-activate.</p>';
        return;
      }


      var userPrompt = buildDeepPrompt(entries, analysis);


      callGroq(apiKey, SYSTEM_PROMPT_DEEP, userPrompt)
        .then(function (result) {
          container.innerHTML =
            '<div class="deep-analysis-content">' + formatDeepAnalysis(result) + "</div>";
        })
        .catch(function (err) {
          container.innerHTML =
            '<p class="error-inline">Could not complete AI analysis. Error: ' +
            escapeHtml(err.message) +
            "</p>";
        })
        .finally(function () {
          loading.classList.add("hidden");
          btn.disabled = false;
        });
    });
  }


  function formatDeepAnalysis(text) {
    return text
      .split("\n")
      .map(function (line) {
        var escaped = escapeHtml(line);
        if (/^#{1,3}\s/.test(line)) {
          return "<h3>" + escaped.replace(/^#{1,3}\s/, "") + "</h3>";
        }
        if (/^[-*•]\s/.test(line)) {
          return "<li>" + escaped.replace(/^[-*•]\s/, "") + "</li>";
        }
        if (line.trim() === "") return "";
        var withBold = escaped.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
        return "<p>" + withBold + "</p>";
      })
      .join("");
  }


  // ================================================================
  // CLEAR ALL
  // ================================================================
  function setupClearAll() {
    el("clear-all-btn").addEventListener("click", function () {
      if (confirm("Delete ALL entries? This cannot be undone.")) {
        clearAllEntries();
        refreshAll([]);
      }
    });
  }


  // ================================================================
  // REFRESH ALL VIEWS
  // ================================================================
  function refreshAll(entries) {
    if (!entries) entries = loadEntries();
    var analysis = analyzeEntries(entries);
    renderDashboard(entries, analysis);
    renderHistory(entries);
    renderAnalyticsTab(entries, analysis);
    checkDailyReminder(entries);
  }


  // ================================================================
  // INIT
  // ================================================================
  function initApp() {
    setupNavigation();
    setupForm();
    setupSettings();
    setupDeepAnalysis();
    setupClearAll();
    setupHardware();
    setupReminder();
    setupHistoryFilter();
    setupReports();
    refreshAll();


    // Restore last AI insight
    var lastInsightRaw = localStorage.getItem(STORAGE_KEYS.lastInsight);
    if (lastInsightRaw) {
      try {
        var parsed = JSON.parse(lastInsightRaw);
        el("dashboard-insight").innerHTML =
          '<p class="insight-text">' + escapeHtml(stripMarkdown(parsed.text)) + "</p>";
        el("insight-time").textContent = "Updated " + timeAgo(parsed.time);
      } catch (e) {
        /* ignore corrupt cache */
      }
    }
  }
  // ================================================================
  // DEMO DATA
  // ================================================================
  function loadDemoData() {
    var demoEntries = [];
    var now = new Date();

    var data = [
      { daysAgo: 13, pain: 2, bodyArea: "none", temperature: 36.6, heartRate: 72, mood: "good", notes: "Feeling okay today." },
      { daysAgo: 12, pain: 4, bodyArea: "back", temperature: 36.9, heartRate: 78, mood: "okay", notes: "Some back stiffness." },
      { daysAgo: 11, pain: 6, bodyArea: "back", temperature: 37.4, heartRate: 85, mood: "tired", notes: "Back pain getting worse." },
      { daysAgo: 10, pain: 7, bodyArea: "back", temperature: 38.1, heartRate: 92, mood: "poor", notes: "Rough day, hard to move." },
      { daysAgo: 9, pain: 5, bodyArea: "back", temperature: 37.8, heartRate: 88, mood: "tired", notes: "" },
      { daysAgo: 8, pain: 3, bodyArea: "back", temperature: 37.1, heartRate: 80, mood: "okay", notes: "Slowly improving." },
      { daysAgo: 7, pain: 2, bodyArea: "none", temperature: 36.7, heartRate: 74, mood: "good", notes: "" },
      { daysAgo: 6, pain: 1, bodyArea: "none", temperature: 36.5, heartRate: 70, mood: "great", notes: "Feeling much better!" },
      { daysAgo: 5, pain: 3, bodyArea: "knee", temperature: 36.8, heartRate: 76, mood: "okay", notes: "Knee a bit sore." },
      { daysAgo: 4, pain: 5, bodyArea: "knee", temperature: 37.2, heartRate: 82, mood: "tired", notes: "Knee worse after walk." },
      { daysAgo: 3, pain: 4, bodyArea: "knee", temperature: 37.0, heartRate: 79, mood: "okay", notes: "" },
      { daysAgo: 2, pain: 2, bodyArea: "none", temperature: 36.6, heartRate: 71, mood: "good", notes: "Rest helped." },
      { daysAgo: 1, pain: 1, bodyArea: "none", temperature: 36.4, heartRate: 68, mood: "great", notes: "" },
      { daysAgo: 0, pain: 3, bodyArea: "head", temperature: 36.9, heartRate: 75, mood: "okay", notes: "Mild headache this morning." },
    ];

    data.forEach(function (d, i) {
      var date = new Date(now);
      date.setDate(date.getDate() - d.daysAgo);
      date.setHours(9, 0, 0, 0);
      demoEntries.push({
        id: Date.now() + i,
        timestamp: date.toISOString(),
        pain: d.pain,
        bodyArea: d.bodyArea,
        temperature: d.temperature,
        heartRate: d.heartRate,
        mood: d.mood,
        notes: d.notes,
      });
    });

    localStorage.setItem(STORAGE_KEYS.entries, JSON.stringify(demoEntries));
  }


  // ================================================================
  // RANDOM DEMO DATA GENERATOR
  // ================================================================
  function generateRandomDemoData() {
    var areas = ["none", "back", "knee", "head", "shoulder", "hip", "neck", "stomach"];
    var moods = ["great", "good", "okay", "tired", "poor"];
    var noteBank = [
      "Feeling okay today.", "Slept well last night.", "Didn't sleep much.",
      "Went for a short walk.", "Stayed in bed most of the day.", "Headache since morning.",
      "Back stiffness after sitting.", "Knee sore after stairs.", "Feeling more tired than usual.",
      "Had a good day overall.", "Shoulder aching.", "Stomach upset.",
      "Rough night, pain kept me up.", "Feeling much better!", "Hip bothering me.",
      "Took it easy today.", "Short walk helped.", "", "", ""
    ];

    function rand(min, max) {
      return Math.random() * (max - min) + min;
    }
    function randInt(min, max) {
      return Math.floor(rand(min, max + 1));
    }
    function pick(arr) {
      return arr[randInt(0, arr.length - 1)];
    }

    // Pick a random scenario: improving, worsening, flare-then-recovery, stable
    var scenarios = ["improving", "worsening", "flare", "stable", "mixed"];
    var scenario = pick(scenarios);
    var focusArea = pick(areas.filter(function (a) { return a !== "none"; }));

    var demoEntries = [];
    var now = new Date();

    for (var daysAgo = 13; daysAgo >= 0; daysAgo--) {
      var dayIndex = 13 - daysAgo; // 0 = oldest, 13 = today
      var pain;

      if (scenario === "improving") {
        pain = Math.max(0, Math.round(8 - dayIndex * 0.5 + rand(-1, 1)));
      } else if (scenario === "worsening") {
        pain = Math.min(10, Math.round(1 + dayIndex * 0.6 + rand(-1, 1)));
      } else if (scenario === "flare") {
        // Pain spikes around day 5-8 then drops
        var mid = Math.abs(dayIndex - 6);
        pain = Math.max(0, Math.round(8 - mid + rand(-1, 1)));
      } else if (scenario === "stable") {
        pain = Math.round(rand(2, 5));
      } else {
        pain = Math.round(rand(0, 8));
      }

      pain = Math.max(0, Math.min(10, pain));

      var temperature = parseFloat((36.0 + pain * 0.1 + rand(-0.3, 0.5)).toFixed(1));
      var heartRate = Math.round(65 + pain * 2.5 + rand(-5, 8));
      temperature = Math.max(35.5, Math.min(40.0, temperature));
      heartRate = Math.max(50, Math.min(140, heartRate));

      var mood;
      if (pain >= 7) mood = pick(["poor", "tired"]);
      else if (pain >= 5) mood = pick(["tired", "okay"]);
      else if (pain >= 3) mood = pick(["okay", "good"]);
      else mood = pick(["good", "great"]);

      var bodyArea = pain >= 3 ? focusArea : "none";
      var notes = pain >= 4 ? pick(noteBank.filter(function (n) { return n !== ""; })) : pick(noteBank);

      var date = new Date(now);
      date.setDate(date.getDate() - daysAgo);
      date.setHours(randInt(7, 11), randInt(0, 59), 0, 0);

      demoEntries.push({
        id: Date.now() + daysAgo,
        timestamp: date.toISOString(),
        pain: pain,
        bodyArea: bodyArea,
        temperature: temperature,
        heartRate: heartRate,
        mood: mood,
        notes: notes,
      });
    }

    localStorage.setItem(STORAGE_KEYS.entries, JSON.stringify(demoEntries));
    localStorage.removeItem(STORAGE_KEYS.lastInsight);
  }

  // ================================================================
  // HARDWARE STATE
  // ================================================================
  var HARDWARE_STATE = { connected: false, device: null, latestTemp: null, latestHR: null };

  function onHardwareReading(temp, heartRate) {
    HARDWARE_STATE.latestTemp = temp;
    HARDWARE_STATE.latestHR = heartRate;
    var tempLive = el("hw-temp-live");
    var hrLive = el("hw-hr-live");
    if (tempLive) tempLive.textContent = temp !== null ? temp.toFixed(1) : "--";
    if (hrLive) hrLive.textContent = heartRate !== null ? heartRate : "--";
  }

  function disconnectHardware() {
    HARDWARE_STATE.connected = false;
    HARDWARE_STATE.device = null;
    HARDWARE_STATE.latestTemp = null;
    HARDWARE_STATE.latestHR = null;
    el("hw-badge").classList.add("hidden");
    el("hw-live-strip").classList.add("hidden");
    el("hw-status-text").textContent = "No device connected";
    el("hw-status-dot").classList.remove("connected");
    el("temp-hw-label").classList.add("hidden");
    el("hr-hw-label").classList.add("hidden");
  }

  function setupHardware() {
    el("connect-hw-btn").addEventListener("click", function () {
      if (!navigator.bluetooth) {
        alert("Web Bluetooth is not supported in this browser. Try Chrome on desktop or Android.");
        return;
      }
      navigator.bluetooth.requestDevice({
        filters: [{ name: "CareTrack" }],
        optionalServices: ["heart_rate", "health_thermometer"]
      }).then(function (device) {
        HARDWARE_STATE.connected = true;
        HARDWARE_STATE.device = device;
        el("hw-status-text").textContent = "Connected: " + device.name;
        el("hw-status-dot").classList.add("connected");
        el("hw-badge").classList.remove("hidden");
        el("hw-live-strip").classList.remove("hidden");
        el("temp-hw-label").classList.remove("hidden");
        el("hr-hw-label").classList.remove("hidden");
        el("settings-modal").classList.add("hidden");
        device.addEventListener("gattserverdisconnected", disconnectHardware);
        // HARDWARE INTEGRATION POINT:
        // Connect to GATT server here and subscribe to characteristic notifications.
        // Call onHardwareReading(temp, heartRate) whenever new data arrives.
        // Example: device.gatt.connect().then(server => server.getPrimaryService('health_thermometer'))...
      }).catch(function (err) {
        if (err.name !== "NotFoundError" && err.name !== "AbortError") {
          alert("Could not connect. Make sure your device is nearby and powered on.");
        }
      });
    });

    var useBtn = el("hw-use-readings");
    if (useBtn) {
      useBtn.addEventListener("click", function () {
        if (HARDWARE_STATE.latestTemp !== null) {
          el("temperature").value = HARDWARE_STATE.latestTemp.toFixed(1);
        }
        if (HARDWARE_STATE.latestHR !== null) {
          el("heart-rate").value = HARDWARE_STATE.latestHR;
        }
      });
    }
  }

  // ================================================================
  // FLAG ENTRIES
  // ================================================================
  function getFlaggedIds() {
    try {
      var raw = localStorage.getItem("caretrack_flagged");
      return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
  }

  function saveFlaggedIds(ids) {
    localStorage.setItem("caretrack_flagged", JSON.stringify(ids));
  }

  function toggleFlagEntry(id) {
    var ids = getFlaggedIds();
    var idx = ids.indexOf(id);
    if (idx === -1) ids.push(id);
    else ids.splice(idx, 1);
    saveFlaggedIds(ids);
  }

  function isEntryFlagged(id) {
    return getFlaggedIds().indexOf(id) !== -1;
  }

  // ================================================================
  // HISTORY FILTER
  // ================================================================
  var currentHistoryFilter = "all";

  function setupHistoryFilter() {
    var filterBtns = document.querySelectorAll(".filter-btn");
    filterBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        filterBtns.forEach(function (b) { b.classList.remove("active"); });
        btn.classList.add("active");
        currentHistoryFilter = btn.getAttribute("data-filter");
        renderHistory(loadEntries());
      });
    });
  }

  // ================================================================
  // DAILY REMINDER
  // ================================================================
  function checkDailyReminder(entries) {
    var banner = el("daily-reminder");
    if (!banner) return;
    var todayStr = new Date().toISOString().split("T")[0];
    var dismissedDate = localStorage.getItem("caretrack_reminder_dismissed");
    if (dismissedDate === todayStr) { banner.classList.add("hidden"); return; }
    var hour = new Date().getHours();
    if (hour < 18) { banner.classList.add("hidden"); return; }
    var hasToday = entries.some(function (e) { return e.timestamp.split("T")[0] === todayStr; });
    if (hasToday) { banner.classList.add("hidden"); return; }
    banner.classList.remove("hidden");
  }

  function setupReminder() {
    var logBtn = el("reminder-log-btn");
    var dismissBtn = el("reminder-dismiss-btn");
    if (logBtn) {
      logBtn.addEventListener("click", function () {
        document.querySelector('[data-tab="new-entry"]').click();
        el("daily-reminder").classList.add("hidden");
      });
    }
    if (dismissBtn) {
      dismissBtn.addEventListener("click", function () {
        var todayStr = new Date().toISOString().split("T")[0];
        localStorage.setItem("caretrack_reminder_dismissed", todayStr);
        el("daily-reminder").classList.add("hidden");
      });
    }
  }

  // ================================================================
  // WELLNESS SCORE
  // ================================================================
  function computeWellnessScore(entry, analysis) {
    var score = 100;
    score -= (entry.pain / 10) * 35;
    var moodPenalty = { great: 0, good: 3, okay: 7, tired: 12, poor: 18 };
    if (entry.mood && moodPenalty[entry.mood] !== undefined) score -= moodPenalty[entry.mood];
    if (typeof entry.temperature === "number") {
      if (entry.temperature > 38.0) score -= 18;
      else if (entry.temperature > 37.5) score -= 8;
      else if (entry.temperature < 36.0) score -= 10;
    }
    if (typeof entry.heartRate === "number") {
      if (entry.heartRate >= 110) score -= 14;
      else if (entry.heartRate >= 100) score -= 6;
      else if (entry.heartRate < 55) score -= 8;
    }
    return Math.max(0, Math.min(100, Math.round(score)));
  }

  function renderWellnessGauge(score) {
    var canvas = el("wellness-gauge");
    if (!canvas) return;
    var ctx = canvas.getContext("2d");
    var w = 110, h = 110, cx = 55, cy = 58, r = 42;
    ctx.clearRect(0, 0, w, h);
    var startAngle = Math.PI * 0.75;
    var endAngle = Math.PI * 2.25;
    var scoreAngle = startAngle + (score / 100) * (endAngle - startAngle);
    ctx.beginPath();
    ctx.arc(cx, cy, r, startAngle, endAngle);
    ctx.strokeStyle = "#e5e7eb";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.stroke();
    var color = score >= 70 ? "#22c55e" : score >= 40 ? "#f59e0b" : "#ef4444";
    ctx.beginPath();
    ctx.arc(cx, cy, r, startAngle, scoreAngle);
    ctx.strokeStyle = color;
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.fillStyle = "#111928";
    ctx.font = "bold 22px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(score, cx, cy);
    var label = score >= 70 ? "Excellent" : score >= 55 ? "Good" : score >= 40 ? "Fair" : "Low";
    var labelEl = el("wellness-label");
    if (labelEl) {
      labelEl.textContent = label;
      labelEl.style.color = color;
    }
  }

  // ================================================================
  // GREETING
  // ================================================================
  function getGreeting(entries, analysis) {
    var h = new Date().getHours();
    var timeGreet = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    var sub = "Start logging to see your personal health insights.";
    if (analysis && analysis.streak >= 100) sub = "100 days logged. That is extraordinary dedication to your health.";
    else if (analysis && analysis.streak >= 60) sub = "60 days strong — you are in very rare company.";
    else if (analysis && analysis.streak >= 30) sub = "30 days of logging. That is genuine commitment.";
    else if (analysis && analysis.streak >= 14) sub = "Two weeks of consistent logging — most people stop long before now.";
    else if (analysis && analysis.streak >= 7) sub = "One full week — you are building a real health habit.";
    else if (analysis && analysis.streak >= 3) sub = "You have logged " + analysis.streak + " days in a row — keep it going.";
    else if (entries && entries.length > 0) sub = "Welcome back. Your health story is building entry by entry.";
    return { heading: timeGreet, sub: sub };
  }

  // ================================================================
  // RECOVERY DETECTION
  // ================================================================
  function detectRecovery(entries) {
    if (entries.length < 3) return null;
    var sorted = entries.slice().sort(function (a, b) { return new Date(a.timestamp) - new Date(b.timestamp); });
    var latest = sorted[sorted.length - 1];
    var recent5 = sorted.slice(-6, -1);
    if (recent5.length < 2) return null;
    var maxRecent = Math.max.apply(null, recent5.map(function (e) { return e.pain; }));
    if (latest.pain <= 5 && maxRecent - latest.pain >= 3) {
      return {
        title: "Recovery Detected",
        msg: "Your pain dropped from " + maxRecent + " to " + latest.pain + " — your body is responding well. Keep resting and staying hydrated."
      };
    }
    return null;
  }

  // ================================================================
  // WEEKLY SUMMARY
  // ================================================================
  function renderWeeklySummary(entries) {
    var card = el("weekly-card");
    if (!card) return;
    var now = new Date();
    var weekAgo = new Date(now); weekAgo.setDate(weekAgo.getDate() - 7);
    var thisWeek = entries.filter(function (e) { return new Date(e.timestamp) >= weekAgo; });
    if (thisWeek.length < 4) { card.classList.add("hidden"); return; }

    var sorted = thisWeek.slice().sort(function (a, b) { return a.pain - b.pain; });
    var bestEntry = sorted[0];
    var worstEntry = sorted[sorted.length - 1];
    var avgThis = average(thisWeek.map(function (e) { return e.pain; }));

    var twoWeeksAgo = new Date(now); twoWeeksAgo.setDate(twoWeeksAgo.getDate() - 14);
    var lastWeek = entries.filter(function (e) {
      var d = new Date(e.timestamp);
      return d >= twoWeeksAgo && d < weekAgo;
    });
    var avgLast = lastWeek.length >= 3 ? average(lastWeek.map(function (e) { return e.pain; })) : null;

    var html = '<div class="weekly-stats">';
    html += '<div class="weekly-stat"><span class="ws-icon">✨</span><div><strong>' + formatDateShort(bestEntry.timestamp) + '</strong><span>Best day — pain ' + bestEntry.pain + '/10</span></div></div>';
    html += '<div class="weekly-stat"><span class="ws-icon">💪</span><div><strong>' + formatDateShort(worstEntry.timestamp) + '</strong><span>Hardest day — pain ' + worstEntry.pain + '/10</span></div></div>';
    if (avgLast !== null) {
      var delta = avgThis - avgLast;
      var sign = delta < 0 ? "↓ " + Math.abs(delta).toFixed(1) + " better than last week" : delta > 0.2 ? "↑ " + delta.toFixed(1) + " higher than last week" : "About the same as last week";
      var signClass = delta < -0.2 ? "ws-positive" : delta > 0.2 ? "ws-negative" : "ws-neutral";
      html += '<div class="weekly-stat"><span class="ws-icon">📊</span><div><strong class="' + signClass + '">' + sign + '</strong><span>vs previous 7 days</span></div></div>';
    }
    html += '</div>';

    var milestones = { 7: "One full week — you're building a real habit.", 14: "Two weeks strong. Most people quit before now.", 30: "30 days. That's genuine dedication.", 60: "60 days. You're in rare company.", 100: "100 days. This is extraordinary." };
    var analysis = analyzeEntries(entries);
    if (milestones[analysis.streak]) {
      html += '<div class="streak-milestone">🔥 ' + milestones[analysis.streak] + '</div>';
    }

    el("weekly-content").innerHTML = html;
    card.classList.remove("hidden");
  }

  // ================================================================
  // PERSONALIZED TIPS
  // ================================================================
  var AREA_TIPS = {
    back: ["Try sleeping on your side with a pillow between your knees to reduce spinal pressure.", "Avoid sitting for more than 45 minutes at a stretch — stand and walk briefly each hour.", "Gentle cat-cow stretches in the morning can help release overnight stiffness.", "Heat applied to the lower back for 15–20 minutes can ease muscle tension without medication.", "When standing, keep your weight evenly distributed on both feet."],
    knee: ["Avoid deep squats and stairs when pain is active — opt for flat surfaces.", "A bag of frozen peas wrapped in a cloth is a simple way to ice the knee for 15 minutes.", "Strengthen the muscles around the knee with seated leg raises — no impact on the joint.", "Wear supportive footwear even indoors — unsupported feet increase knee load.", "Swimming and cycling are low-impact ways to stay active while protecting the knee."],
    head: ["Dehydration is one of the most common headache triggers — aim for 8 glasses of water today.", "If the headache started after screen time, step away and rest your eyes in a dark room for 20 minutes.", "Gentle pressure on the temples in small circular motions can ease tension headaches.", "A consistent sleep and wake time helps reduce the frequency of recurring headaches.", "Avoid loud environments and bright light until the headache passes."],
    shoulder: ["Avoid reaching overhead or lifting on the affected side while pain is present.", "Apply a warm compress to the shoulder for 10–15 minutes to ease muscle tension.", "Gentle pendulum swings — letting your arm hang and swing in small circles — can maintain mobility.", "Sleep on the unaffected side with a pillow supporting the sore arm.", "Check your sitting posture — slouching pulls the shoulders forward and increases strain."],
    neck: ["Keep your screen at eye level — looking down at a phone or laptop strains neck muscles significantly.", "A slow chin-tuck exercise (draw your chin straight back) can release tension in the upper neck.", "Apply heat to the back of the neck for 15 minutes to loosen tight muscles.", "Avoid sleeping on your stomach — it forces the neck to rotate for hours.", "Check your pillow height — it should keep your head neutral, not pushed up or dropped down."],
    chest: ["Track whether the sensation changes with breathing or movement — this is useful context for your doctor.", "Avoid caffeine today if you are also noticing heart rate changes.", "Deep, slow breathing exercises can help if the discomfort feels tension-related.", "Stay well-rested — fatigue can amplify chest discomfort.", "If chest pain is sharp, spreading to your arm or jaw, or accompanied by shortness of breath, seek medical attention right away."],
    stomach: ["Eat smaller meals slowly today — large meals can worsen abdominal discomfort.", "Warm water or herbal tea (ginger or peppermint) may ease mild stomach discomfort.", "Note what you ate in the past 24 hours — food triggers are a common pattern worth tracking.", "Avoid lying down immediately after eating — stay upright for at least 30 minutes.", "Gentle walking after meals can support digestion better than resting."],
    hip: ["Avoid crossing your legs at the knee — this rotates the hip joint and increases pressure.", "A small pillow under the affected hip when lying on your side reduces joint stress.", "Gentle hip circles in a seated position can maintain range of motion without impact.", "Avoid low chairs and sofas — getting up from them places significant force on hip joints.", "Heat applied to the hip area before movement and ice after activity is a common and effective approach."],
    none: ["A short 10-minute walk — even indoors — has measurable benefits for energy and mood.", "Drink a glass of water now. Most people are mildly dehydrated without realizing it.", "Five slow, deep breaths can reset your nervous system in under a minute.", "Logging your health consistently, even on good days, creates the baseline that makes patterns visible.", "Rest is productive — your body does most of its repair work while you sleep."],
    other: ["Track exactly where the pain is located — specificity helps your doctor significantly.", "Note whether it's constant or comes and goes, sharp or dull — these distinctions matter.", "Rest the affected area as much as practically possible today.", "If this is a new or unusual pain, make a note to mention it at your next medical appointment.", "Staying hydrated and rested supports recovery from most types of discomfort."]
  };

  function renderTipsCard(entries) {
    var card = el("tips-card");
    if (!card || entries.length === 0) { if (card) card.classList.add("hidden"); return; }
    var sorted = entries.slice().sort(function (a, b) { return new Date(b.timestamp) - new Date(a.timestamp); });
    var areaCounts = {};
    sorted.slice(0, 10).forEach(function (e) {
      var a = e.bodyArea || "none";
      areaCounts[a] = (areaCounts[a] || 0) + 1;
    });
    var topArea = Object.keys(areaCounts).sort(function (a, b) { return areaCounts[b] - areaCounts[a]; })[0] || "none";
    var tips = AREA_TIPS[topArea] || AREA_TIPS["none"];
    var shuffled = tips.slice().sort(function () { return Math.random() - 0.5; }).slice(0, 3);
    var html = "";
    shuffled.forEach(function (tip, i) {
      html += '<div class="tip-item"><span class="tip-num">' + (i + 1) + '</span><p>' + escapeHtml(tip) + '</p></div>';
    });
    el("tips-content").innerHTML = html;
    card.classList.remove("hidden");
  }

  // ================================================================
  // PAIN BODY MAP
  // ================================================================
  function renderBodyMap(entries) {
    var container = el("body-map-container");
    if (!container) return;

    var counts = { head: 0, neck: 0, shoulder: 0, chest: 0, back: 0, stomach: 0, hip: 0, knee: 0 };
    entries.forEach(function (e) {
      if (e.bodyArea && counts[e.bodyArea] !== undefined && e.pain > 0) counts[e.bodyArea]++;
    });

    var maxCount = Math.max.apply(null, Object.values ? Object.values(counts) : Object.keys(counts).map(function (k) { return counts[k]; }));

    function getColor(count) {
      if (count === 0 || maxCount === 0) return "#f3f4f6";
      var ratio = count / maxCount;
      var r = Math.round(243 + ratio * (220 - 243));
      var g = Math.round(244 + ratio * (38 - 244));
      var b = Math.round(246 + ratio * (38 - 246));
      if (ratio > 0.6) { r = 220; g = Math.round(38 - (ratio - 0.6) / 0.4 * 38); b = Math.round(38 - (ratio - 0.6) / 0.4 * 38); }
      if (ratio <= 0.3) { r = 250; g = Math.round(200 - ratio / 0.3 * 50); b = Math.round(150 - ratio / 0.3 * 50); }
      else if (ratio <= 0.6) { r = 248; g = Math.round(150 - (ratio - 0.3) / 0.3 * 80); b = 0; }
      else { r = Math.round(240 + (1 - ratio) / 0.4 * 10); g = Math.round(70 * (1 - ratio) / 0.4); b = 0; }
      return "rgb(" + r + "," + g + "," + b + ")";
    }

    function badgeHtml(area) {
      if (counts[area] === 0) return "";
      return '<title>' + area + ': ' + counts[area] + ' entries</title>';
    }

    var svgHtml = '<svg viewBox="0 0 200 400" class="body-map-svg" xmlns="http://www.w3.org/2000/svg">' +
      // Head
      '<ellipse cx="100" cy="38" rx="30" ry="33" fill="' + getColor(counts.head) + '" stroke="#d1d5db" stroke-width="1.5"><title>Head: ' + counts.head + ' entries</title></ellipse>' +
      // Neck
      '<rect x="90" y="68" width="20" height="18" rx="4" fill="' + getColor(counts.neck) + '" stroke="#d1d5db" stroke-width="1.5"><title>Neck: ' + counts.neck + ' entries</title></rect>' +
      // Left shoulder
      '<ellipse cx="58" cy="100" rx="26" ry="15" fill="' + getColor(counts.shoulder) + '" stroke="#d1d5db" stroke-width="1.5"><title>Shoulder: ' + counts.shoulder + ' entries</title></ellipse>' +
      // Right shoulder
      '<ellipse cx="142" cy="100" rx="26" ry="15" fill="' + getColor(counts.shoulder) + '" stroke="#d1d5db" stroke-width="1.5"><title>Shoulder: ' + counts.shoulder + ' entries</title></ellipse>' +
      // Upper arms
      '<rect x="32" y="110" width="24" height="55" rx="10" fill="#f9fafb" stroke="#e5e7eb" stroke-width="1"/>' +
      '<rect x="144" y="110" width="24" height="55" rx="10" fill="#f9fafb" stroke="#e5e7eb" stroke-width="1"/>' +
      // Chest/Back torso
      '<rect x="70" y="84" width="60" height="68" rx="8" fill="' + getColor(counts.chest) + '" stroke="#d1d5db" stroke-width="1.5"><title>Chest/Back: ' + counts.chest + ' entries</title></rect>' +
      // Back overlay label
      (counts.back > 0 ? '<rect x="72" y="86" width="56" height="64" rx="6" fill="' + getColor(counts.back) + '" stroke="none" opacity="0.5"><title>Back: ' + counts.back + ' entries</title></rect>' : '') +
      // Stomach
      '<rect x="72" y="150" width="56" height="52" rx="6" fill="' + getColor(counts.stomach) + '" stroke="#d1d5db" stroke-width="1.5"><title>Stomach: ' + counts.stomach + ' entries</title></rect>' +
      // Forearms
      '<rect x="34" y="162" width="20" height="44" rx="8" fill="#f9fafb" stroke="#e5e7eb" stroke-width="1"/>' +
      '<rect x="146" y="162" width="20" height="44" rx="8" fill="#f9fafb" stroke="#e5e7eb" stroke-width="1"/>' +
      // Hips
      '<ellipse cx="100" cy="215" rx="46" ry="20" fill="' + getColor(counts.hip) + '" stroke="#d1d5db" stroke-width="1.5"><title>Hip: ' + counts.hip + ' entries</title></ellipse>' +
      // Upper legs
      '<rect x="60" y="228" width="32" height="55" rx="10" fill="#f9fafb" stroke="#e5e7eb" stroke-width="1"/>' +
      '<rect x="108" y="228" width="32" height="55" rx="10" fill="#f9fafb" stroke="#e5e7eb" stroke-width="1"/>' +
      // Knees
      '<ellipse cx="76" cy="292" rx="20" ry="15" fill="' + getColor(counts.knee) + '" stroke="#d1d5db" stroke-width="1.5"><title>Knee: ' + counts.knee + ' entries</title></ellipse>' +
      '<ellipse cx="124" cy="292" rx="20" ry="15" fill="' + getColor(counts.knee) + '" stroke="#d1d5db" stroke-width="1.5"><title>Knee: ' + counts.knee + ' entries</title></ellipse>' +
      // Lower legs
      '<rect x="62" y="304" width="28" height="50" rx="10" fill="#f9fafb" stroke="#e5e7eb" stroke-width="1"/>' +
      '<rect x="110" y="304" width="28" height="50" rx="10" fill="#f9fafb" stroke="#e5e7eb" stroke-width="1"/>' +
      // Area labels
      (counts.head > 0 ? '<text x="100" y="40" text-anchor="middle" font-size="9" fill="#374151" font-weight="600">' + counts.head + '</text>' : '') +
      (counts.neck > 0 ? '<text x="100" y="80" text-anchor="middle" font-size="8" fill="#374151" font-weight="600">' + counts.neck + '</text>' : '') +
      (counts.shoulder > 0 ? '<text x="58" y="103" text-anchor="middle" font-size="8" fill="#374151" font-weight="600">' + counts.shoulder + '</text>' : '') +
      (counts.chest > 0 ? '<text x="100" y="115" text-anchor="middle" font-size="9" fill="#374151" font-weight="600">' + counts.chest + '</text>' : '') +
      (counts.back > 0 ? '<text x="100" y="127" text-anchor="middle" font-size="8" fill="#374151" font-style="italic">' + counts.back + ' back</text>' : '') +
      (counts.stomach > 0 ? '<text x="100" y="178" text-anchor="middle" font-size="9" fill="#374151" font-weight="600">' + counts.stomach + '</text>' : '') +
      (counts.hip > 0 ? '<text x="100" y="218" text-anchor="middle" font-size="9" fill="#374151" font-weight="600">' + counts.hip + '</text>' : '') +
      (counts.knee > 0 ? '<text x="76" y="295" text-anchor="middle" font-size="8" fill="#374151" font-weight="600">' + counts.knee + '</text>' : '') +
      '</svg>';

    var legendHtml = '';
    if (maxCount > 0) {
      var topAreas = Object.keys(counts)
        .filter(function (k) { return counts[k] > 0; })
        .sort(function (a, b) { return counts[b] - counts[a]; })
        .slice(0, 3);
      legendHtml = '<div class="body-map-legend"><strong>Most affected:</strong> ' +
        topAreas.map(function (a) { return a + ' (' + counts[a] + ')'; }).join(', ') +
        '</div>';
    } else {
      svgHtml = '<p class="placeholder-text" style="text-align:center;padding:40px 0">No pain location data yet.</p>';
    }

    container.innerHTML = svgHtml + legendHtml;
  }

  // ================================================================
  // 90-DAY HEATMAP
  // ================================================================
  function renderHeatmap(entries) {
    var canvas = el("heatmap-canvas");
    if (!canvas) return;

    var entryMap = {};
    entries.forEach(function (e) {
      var d = e.timestamp.split("T")[0];
      if (!entryMap[d] || e.pain > entryMap[d]) entryMap[d] = e.pain;
    });

    var cellSize = 14, gap = 3, step = cellSize + gap;
    var cols = 13, rows = 7;
    var padLeft = 24, padTop = 24;
    var w = padLeft + cols * step + gap;
    var h = padTop + rows * step + 20;

    var dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    var ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    function painColor(pain) {
      if (pain === undefined) return "#e5e7eb";
      if (pain <= 2) return "#86efac";
      if (pain <= 5) return "#fbbf24";
      if (pain <= 8) return "#f87171";
      return "#991b1b";
    }

    var today = new Date(); today.setHours(0, 0, 0, 0);
    var dayOfWeek = today.getDay();
    var startDate = new Date(today);
    startDate.setDate(startDate.getDate() - (cols * rows - 1) - dayOfWeek);

    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var lastMonth = -1;

    for (var col = 0; col < cols; col++) {
      for (var row = 0; row < rows; row++) {
        var d = new Date(startDate);
        d.setDate(d.getDate() + col * 7 + row);
        if (d > today) continue;
        var ds = d.toISOString().split("T")[0];
        var pain = entryMap[ds];
        var x = padLeft + col * step;
        var y = padTop + row * step;
        ctx.fillStyle = painColor(pain);
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(x, y, cellSize, cellSize, 3) : (function () { ctx.rect(x, y, cellSize, cellSize); })();
        ctx.fill();
        if (row === 0 && d.getMonth() !== lastMonth) {
          lastMonth = d.getMonth();
          ctx.fillStyle = "#9ca3af";
          ctx.font = "9px -apple-system, sans-serif";
          ctx.textAlign = "left";
          ctx.fillText(months[d.getMonth()], x, padTop - 8);
        }
      }
    }

    var dayLabels = ["M", "", "W", "", "F", "", ""];
    dayLabels.forEach(function (label, i) {
      if (!label) return;
      ctx.fillStyle = "#9ca3af";
      ctx.font = "9px -apple-system, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(label, padLeft - 4, padTop + i * step + cellSize - 2);
    });
  }

  // ================================================================
  // DOCTOR REPORT
  // ================================================================
  function generateDoctorReport(entries, analysis) {
    if (!entries.length) return "<p>No data to report.</p>";
    var sorted = entries.slice().sort(function (a, b) { return new Date(a.timestamp) - new Date(b.timestamp); });
    var flaggedIds = getFlaggedIds();
    var now = new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
    var firstDate = formatDateFull(sorted[0].timestamp);
    var lastDate = formatDateFull(sorted[sorted.length - 1].timestamp);

    var areaCounts = {};
    sorted.forEach(function (e) {
      if (e.bodyArea && e.bodyArea !== "none") areaCounts[e.bodyArea] = (areaCounts[e.bodyArea] || 0) + 1;
    });
    var topAreas = Object.keys(areaCounts).sort(function (a, b) { return areaCounts[b] - areaCounts[a]; }).slice(0, 3);

    var html = '<div class="doctor-report">';
    html += '<div class="report-header"><h3>Patient Health Summary</h3><p class="report-meta">Generated by CareTrack &mdash; ' + now + '</p></div>';
    html += '<div class="report-section"><h4>Summary Period</h4><p>' + firstDate + ' to ' + lastDate + ' &mdash; <strong>' + analysis.summary.total + ' entries logged</strong></p></div>';

    html += '<div class="report-section"><h4>Vital Signs (Last 7 Days)</h4><table class="report-table">';
    if (analysis.summary.avgTemp !== null) html += '<tr><td>Average Temperature</td><td><strong>' + analysis.summary.avgTemp.toFixed(1) + '°C</strong></td></tr>';
    if (analysis.summary.latestTemp !== null) html += '<tr><td>Most Recent Temperature</td><td>' + analysis.summary.latestTemp + '°C</td></tr>';
    if (analysis.summary.avgHR !== null) html += '<tr><td>Average Heart Rate</td><td><strong>' + analysis.summary.avgHR.toFixed(0) + ' bpm</strong></td></tr>';
    if (analysis.summary.latestHR !== null) html += '<tr><td>Most Recent Heart Rate</td><td>' + analysis.summary.latestHR + ' bpm</td></tr>';
    html += '</table></div>';

    html += '<div class="report-section"><h4>Pain Profile</h4><table class="report-table">';
    if (analysis.summary.avgPain !== null) html += '<tr><td>7-Day Average Pain</td><td><strong>' + analysis.summary.avgPain.toFixed(1) + '/10</strong></td></tr>';
    var maxPain = Math.max.apply(null, sorted.map(function (e) { return e.pain; }));
    html += '<tr><td>Highest Recorded Pain</td><td>' + maxPain + '/10</td></tr>';
    html += '<tr><td>Pain Trend</td><td>' + analysis.trends.pain + '</td></tr>';
    if (topAreas.length) html += '<tr><td>Most Affected Areas</td><td>' + topAreas.join(', ') + '</td></tr>';
    html += '</table></div>';

    if (analysis.anomalies.length > 0) {
      html += '<div class="report-section"><h4>Notable Events</h4><ul class="report-list">';
      analysis.anomalies.forEach(function (a) { html += '<li>' + escapeHtml(a.message) + '</li>'; });
      html += '</ul></div>';
    }

    if (analysis.correlations.length > 0) {
      html += '<div class="report-section"><h4>Observed Patterns</h4><ul class="report-list">';
      analysis.correlations.forEach(function (c) { html += '<li>' + escapeHtml(c) + '</li>'; });
      html += '</ul></div>';
    }

    var flaggedEntries = sorted.filter(function (e) { return flaggedIds.indexOf(e.id) !== -1; });
    if (flaggedEntries.length > 0) {
      html += '<div class="report-section"><h4>⭐ Patient-Flagged Entries</h4><ul class="report-list">';
      flaggedEntries.forEach(function (e) {
        html += '<li>' + formatDateFull(e.timestamp) + ': Pain ' + e.pain + '/10';
        if (e.bodyArea && e.bodyArea !== "none") html += ' (' + escapeHtml(e.bodyArea) + ')';
        if (e.notes) html += ' — "' + escapeHtml(e.notes) + '"';
        html += '</li>';
      });
      html += '</ul></div>';
    }

    html += '<div class="report-section"><h4>Consistency</h4><p>Logging streak at time of report: <strong>' + analysis.streak + ' day' + (analysis.streak !== 1 ? 's' : '') + '</strong></p></div>';
    html += '<div class="report-footer"><p>This summary was generated from self-reported data via CareTrack. It is not a clinical diagnosis. Please review with your healthcare provider.</p></div>';
    html += '</div>';
    return html;
  }

  // ================================================================
  // CAREGIVER SUMMARY
  // ================================================================
  function generateCaregiverSummary(entries, analysis) {
    if (!entries.length) return "<p>No data available yet.</p>";
    var sorted = entries.slice().sort(function (a, b) { return new Date(a.timestamp) - new Date(b.timestamp); });
    var recent7 = sorted.slice(-7);
    var avgPain = average(recent7.map(function (e) { return e.pain; }));

    var areaCounts = {};
    sorted.forEach(function (e) {
      if (e.bodyArea && e.bodyArea !== "none") areaCounts[e.bodyArea] = (areaCounts[e.bodyArea] || 0) + 1;
    });
    var topArea = Object.keys(areaCounts).sort(function (a, b) { return areaCounts[b] - areaCounts[a]; })[0];

    var wellnessDesc = analysis.trends.pain === "falling" ? "improving" : analysis.trends.pain === "rising" ? "worsening" : "stable";
    var now = new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

    var html = '<div class="caregiver-report">';
    html += '<div class="report-header"><h3>Health Update</h3><p class="report-meta">Prepared by CareTrack &mdash; ' + now + '</p></div>';

    html += '<div class="report-section"><h4>Overall Status</h4>';
    html += '<p>Their health has been <strong>' + wellnessDesc + '</strong> over the last week. ';
    if (avgPain !== null) {
      if (avgPain <= 2) html += 'Pain has been low, averaging ' + avgPain.toFixed(1) + '/10.';
      else if (avgPain <= 5) html += 'They have had moderate pain averaging ' + avgPain.toFixed(1) + '/10.';
      else html += 'Pain has been significant, averaging ' + avgPain.toFixed(1) + '/10 — this is worth discussing with a doctor.';
    }
    html += '</p></div>';

    html += '<div class="report-section"><h4>Last 7 Days</h4>';
    html += '<p>They logged ' + recent7.length + ' entries this week';
    if (topArea) html += ', with pain reported most often in the ' + topArea;
    html += '.</p>';
    var latestEntry = sorted[sorted.length - 1];
    if (latestEntry) {
      html += '<p>Their most recent entry was on ' + formatDateFull(latestEntry.timestamp) + ': pain ' + latestEntry.pain + '/10';
      if (latestEntry.mood) html += ', feeling ' + latestEntry.mood;
      if (latestEntry.notes) html += ' — they noted: "' + escapeHtml(latestEntry.notes) + '"';
      html += '.</p>';
    }
    html += '</div>';

    if (analysis.anomalies.length > 0) {
      html += '<div class="report-section"><h4>When to Check In More Closely</h4><ul class="report-list">';
      analysis.anomalies.forEach(function (a) { html += '<li>' + escapeHtml(a.message) + '</li>'; });
      html += '</ul></div>';
    }

    html += '<div class="report-section"><h4>Consistency</h4>';
    if (analysis.streak >= 7) html += '<p>They have logged their health for <strong>' + analysis.streak + ' days in a row</strong> — they are staying on top of it.</p>';
    else if (analysis.streak >= 3) html += '<p>They have logged for ' + analysis.streak + ' consecutive days.</p>';
    else html += '<p>They have logged ' + analysis.summary.total + ' entries in total.</p>';
    html += '</div>';

    html += '<div class="report-footer"><p>This summary is generated from self-reported health tracking data. It is not a medical assessment. If you have concerns, please contact their healthcare provider.</p></div>';
    html += '</div>';
    return html;
  }

  // ================================================================
  // SETUP REPORTS
  // ================================================================
  function setupReports() {
    function openModal(modalId) { el(modalId).classList.remove("hidden"); }
    function closeModal(modalId) { el(modalId).classList.add("hidden"); }

    function setupModal(modalId, closeId, printId, copyId, contentId) {
      var closeBtn = el(closeId);
      var modal = el(modalId);
      if (closeBtn) closeBtn.addEventListener("click", function () { closeModal(modalId); });
      if (modal) modal.addEventListener("click", function (e) { if (e.target === modal) closeModal(modalId); });
      var printBtn = el(printId);
      if (printBtn) printBtn.addEventListener("click", function () { window.print(); });
      var copyBtn = el(copyId);
      if (copyBtn) copyBtn.addEventListener("click", function () {
        var content = el(contentId);
        if (content) {
          var text = content.innerText || content.textContent;
          if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { copyBtn.textContent = "Copied!"; setTimeout(function () { copyBtn.textContent = "Copy Text"; }, 2000); });
        }
      });
    }

    setupModal("doctor-modal", "doctor-close", "doctor-print-btn", "doctor-copy-btn", "doctor-report-content");
    setupModal("caregiver-modal", "caregiver-close", "caregiver-print-btn", "caregiver-copy-btn", "caregiver-content");

    var doctorBtn = el("doctor-prep-btn");
    if (doctorBtn) {
      doctorBtn.addEventListener("click", function () {
        var entries = loadEntries();
        var analysis = analyzeEntries(entries);
        el("doctor-report-content").innerHTML = generateDoctorReport(entries, analysis);
        openModal("doctor-modal");
      });
    }

    var caregiverBtn = el("caregiver-btn");
    if (caregiverBtn) {
      caregiverBtn.addEventListener("click", function () {
        var entries = loadEntries();
        var analysis = analyzeEntries(entries);
        el("caregiver-content").innerHTML = generateCaregiverSummary(entries, analysis);
        openModal("caregiver-modal");
      });
    }
  }

  // ================================================================
  // ENTRY POINT
  // ================================================================
  document.addEventListener("DOMContentLoaded", function () {
    setupActivation();

    el("demo-btn").addEventListener("click", function () {
      loadDemoData();
      el("activation-screen").classList.add("hidden");
      el("app").classList.remove("hidden");
      initApp();
    });


    var apiKey = getApiKey();
    if (apiKey) {
      el("activation-screen").classList.add("hidden");
      el("app").classList.remove("hidden");
      initApp();
    }
  });

  // Expose IIFE-private functions for the Health Companion block in the outer DOMContentLoaded
  window._ctI = {
    callGroq: callGroq,
    getApiKey: getApiKey,
    loadEntries: loadEntries,
    analyzeEntries: analyzeEntries,
    escapeHtml: escapeHtml,
    formatDateShort: formatDateShort,
    hookRefresh: function (fn) {
      var _old = refreshAll;
      refreshAll = function (entries) { _old(entries); fn(entries); };
    }
  };

})();

document.addEventListener("DOMContentLoaded", function () {
  //--Confetti when entry is save and submitted--YAY---//
  var _confettiRunning = false;
  function launchConfetti() {
    var canvas = document.getElementById("confetti-canvas");
    if (!canvas) return;
    if (_confettiRunning) return;   // guard: never stack animation loops (prevents glitching)
    _confettiRunning = true;

    var ctx = canvas.getContext("2d");
    var dpr = window.devicePixelRatio || 1;
    var W = window.innerWidth;
    var H = window.innerHeight;
    // Size the drawing buffer for the display's pixel density so confetti stays crisp
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var colors = ["#1A56DB", "#0E9F6E", "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899"];

    var particles = [];
    for (var i = 0; i < 130; i++) {
      particles.push({
        x: Math.random() * W,
        y: -10,
        vx: (Math.random() - 0.5) * 7,
        vy: Math.random() * 4 + 2,
        color: colors[Math.floor(Math.random() * colors.length)],
        size: Math.random() * 9 + 4,
        rotation: Math.random() * 360,
        rotSpeed: (Math.random() - 0.5) * 12,
      });
    }
    var frame = 0;
    var maxFrames = 110;
    function draw() {
      ctx.clearRect(0, 0, W, H);
      particles.forEach(function (p) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.12;
        p.rotation += p.rotSpeed;
        var opacity = Math.max(0, 1 - frame / maxFrames);
        ctx.save();
        ctx.globalAlpha = opacity;
        ctx.fillStyle = p.color;
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rotation * Math.PI) / 180);
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.5);
        ctx.restore();

      });
      frame++;
      if (frame < maxFrames) requestAnimationFrame(draw);
      else { ctx.clearRect(0, 0, W, H); _confettiRunning = false; }
    }
    draw();
  }

  var successEl = document.getElementById("form-success");
  if (successEl) {
    new MutationObserver(function (mutations) {
      mutations.forEach(function (m) {
        if (m.type === "attributes" && m.attributeName === "class") {
          if (!successEl.classList.contains("hidden")) launchConfetti();
        }
      });
    }).observe(successEl, { attributes: true });
  }
  //--- SO this is like a typewriter...when the AI talks it portrays its textt as a typewriter effect --- -- -
  function typewrite(el, text, speed) {
    el.textContent = "";
    var i = 0;
    var cursor = document.createElement("span");
    cursor.className = "typewriter-cursor";
    cursor.textContent = "|";
    el.appendChild(cursor);
    var interval = setInterval(function () {
      if (i < text.length) {
        el.insertBefore(document.createTextNode(text[i]), cursor);
        i++;
      } else {
        clearInterval(interval);
        setTimeout(function () { if (cursor.parentNode) cursor.remove(); }, 600);
      }
    }, speed || 16);
  }

  var insightEl = document.getElementById("dashboard-insight");
  if (insightEl) {
    new MutationObserver(function () {
      var p = insightEl.querySelector(".insight-text");
      if (p && p.textContent.length > 10 && !p.querySelector(".typewriter-cursor")) {
        var text = p.textContent;
        typewrite(p, text, 16);
      }
    }).observe(insightEl, { childList: true, subtree: true });
  }
  // ---  ANIMATED COUNTERS for statistical numbers ---
  function animateCounter(el, target, isDecimal, suffix) {
    if (isNaN(target) || target <= 0) return;
    suffix = suffix || "";
    el._lastTarget = target;       // remember what we're counting to
    // Backgrounded tabs throttle requestAnimationFrame — show the final value directly
    // so the counter can never freeze on an intermediate number.
    if (document.hidden) {
      el.textContent = (isDecimal ? target.toFixed(1) : Math.round(target)) + suffix;
      el._animating = false;
      return;
    }
    el._animating = true;          // suppress the observer while WE write the value
    var start = 0;
    var duration = 900;
    var startTime = null;
    function step(timestamp) {
      if (!startTime) startTime = timestamp;
      var progress = Math.min((timestamp - startTime) / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3);
      var current = start + (target - start) * eased;
      el.textContent = (isDecimal ? current.toFixed(1) : Math.round(current)) + suffix;
      if (progress < 1) requestAnimationFrame(step);
      else el._animating = false;
    }
    requestAnimationFrame(step);
  }

  [
    { id: "stat-total", decimal: false, suffix: "" },
    { id: "stat-avg-pain", decimal: true, suffix: "" },
    { id: "stat-latest-hr", decimal: false, suffix: " bpm" },
  ].forEach(function (cfg) {
    var statEl = document.getElementById(cfg.id);
    if (!statEl) return;
    new MutationObserver(function () {
      // Ignore mutations that the animation itself is producing, and don't
      // re-run when the element already shows the value we last animated to.
      if (statEl._animating) return;
      var raw = parseFloat(statEl.textContent);
      if (isNaN(raw) || raw <= 0) return;
      if (statEl._lastTarget === raw) return;
      animateCounter(statEl, raw, cfg.decimal, cfg.suffix);
    }).observe(statEl, { childList: true, characterData: true, subtree: true });
  });

  // --- STREAK fire BADGE ---
  function showStreakBadge(streak) {
    var old = document.getElementById("streak-fire-badge");
    if (old) old.remove();
    if (streak < 3) return;
    var fire = streak >= 30 ? "🔥🔥🔥" : streak >= 14 ? "🔥🔥" : "🔥";
    var badge = document.createElement("div");
    badge.id = "streak-fire-badge";
    badge.className = "streak-fire-badge";
    badge.innerHTML = fire + " <strong>" + streak + "-day streak!</strong>";
    var greetCard = document.querySelector(".greeting-card");
    if (greetCard) greetCard.appendChild(badge);
  }

  var greetSub = document.getElementById("greeting-sub");
  if (greetSub) {
    new MutationObserver(function () {
      try {
        var e = loadEntries();
        if (e.length > 0) showStreakBadge(analyzeEntries(e).streak);
      } catch (err) { }
    }).observe(greetSub, { childList: true, characterData: true, subtree: true });
  }

  // --- basically a pulse RING on the hr card ---
  var hrStatEl = document.getElementById("stat-latest-hr");
  if (hrStatEl) {
    var hrCard = hrStatEl.closest(".stat-card");
    if (hrCard) hrCard.classList.add("hr-pulse-card");
  }

  //---random welcome message-
  var placeholderEl = document.querySelector("#dashboard-insight .placeholder-text");
  if (placeholderEl) {
    var welcomes = [

      "Ready when you are. How are you feeling today?",
      "The best time to log was yesterday. The second best time is now.",
      "Your health is a journey. Let's track it together.",
      "Consistency is key. Keep logging your health data.",
      "Your entries help paint a clearer picture of your health over time.",
      "Small steps lead to big changes. Keep tracking your progress.",
      "Your health insights are just a few clicks away. Let's get started.",
      "Logging your health today can make a difference tomorrow.",
      "Stay on top of your health. Every entry counts."

    ];
    placeholderEl.textContent = welcomes[Math.floor(Math.random() * welcomes.length)];
  }






















  // ================================================================
  // HEALTH COMPANION — CHAT + VITAL ALERTS
  // ================================================================

  // Expose internals so outer code can call them
  window._ct = {
    callGroq: window._ctI.callGroq,
    getApiKey: window._ctI.getApiKey,
    loadEntries: window._ctI.loadEntries,
    analyzeEntries: window._ctI.analyzeEntries,
    buildChatPrompt: null,   // set below
    renderVitalAlert: null,  // set below
    chatSystemPrompt: "You are CareTrack's personal health data companion. You have been given the user's complete self-reported health history. Answer their question SPECIFICALLY using their actual data — not generic health advice. Rules: (1) Reference real numbers and dates from their data. (2) Be warm, conversational, and clear. (3) Never diagnose, prescribe, or imply a medical condition. (4) If data shows something potentially concerning and it relates to their question, mention it gently and suggest speaking to a doctor. (5) Keep answers under 130 words — concise is kind. (6) If the data doesn't contain enough information, say so and suggest what they should start tracking."
  };

  // Build rich context prompt for chat — uses ALL stored data
  function buildChatPrompt(question, entries, analysis) {
    if (!entries || !entries.length)
      return "The user has no health data logged yet. Question: " + question + "\nWarmly tell them to log some data first so you can help.";

    var sorted = entries.slice().sort(function (a, b) { return new Date(a.timestamp) - new Date(b.timestamp); });
    var r30 = sorted.slice(-30);
    var avg = function (arr) { return arr.length ? arr.reduce(function (s, v) { return s + v; }, 0) / arr.length : null; };

    var pains = r30.map(function (e) { return e.pain; });
    var temps = r30.filter(function (e) { return e.temperature != null; });
    var hrs = r30.filter(function (e) { return e.heartRate != null; });
    var slps = r30.filter(function (e) { return e.sleepHours != null; });
    var bps = r30.filter(function (e) { return e.bpSystolic != null; });
    var spo2s = r30.filter(function (e) { return e.spo2 != null; });

    var moodMap = {};
    r30.forEach(function (e) { if (e.mood) moodMap[e.mood] = (moodMap[e.mood] || 0) + 1; });
    var topMood = Object.keys(moodMap).sort(function (a, b) { return moodMap[b] - moodMap[a]; })[0];

    var symMap = {};
    r30.forEach(function (e) { if (e.symptoms) e.symptoms.forEach(function (s) { symMap[s] = (symMap[s] || 0) + 1; }); });
    var topSyms = Object.keys(symMap).sort(function (a, b) { return symMap[b] - symMap[a]; }).slice(0, 5);

    var areaMap = {};
    r30.forEach(function (e) { if (e.bodyArea && e.bodyArea !== "none") areaMap[e.bodyArea] = (areaMap[e.bodyArea] || 0) + 1; });
    var topArea = Object.keys(areaMap).sort(function (a, b) { return areaMap[b] - areaMap[a]; })[0];

    var ctx = "=== USER HEALTH DATA (" + entries.length + " total entries — last 30 used for averages) ===\n";
    ctx += "Range: " + window._ctI.formatDateShort(sorted[0].timestamp) + " → " + window._ctI.formatDateShort(sorted[sorted.length - 1].timestamp) + "\n";
    ctx += "Logging streak: " + (analysis.streak || 0) + " consecutive days\n\n";

    ctx += "AVERAGES (last 30 entries):\n";
    var ap = avg(pains);
    if (ap != null) ctx += "  Pain: " + ap.toFixed(1) + "/10  (trend: " + ((analysis.trends && analysis.trends.pain) || "unknown") + ")\n";
    if (topArea) ctx += "  Most affected body area: " + topArea + "\n";
    if (topMood) ctx += "  Most common mood: " + topMood + " (" + moodMap[topMood] + " times)\n";
    if (temps.length) ctx += "  Temp: avg " + avg(temps.map(function (e) { return e.temperature; })).toFixed(1) + "°C (" + temps.length + " readings)\n";
    if (hrs.length) ctx += "  HR: avg " + avg(hrs.map(function (e) { return e.heartRate; })).toFixed(0) + " bpm (" + hrs.length + " readings)\n";
    if (slps.length) ctx += "  Sleep: avg " + avg(slps.map(function (e) { return e.sleepHours; })).toFixed(1) + "h (" + slps.length + " nights)\n";
    if (bps.length) {
      ctx += "  BP: avg " + avg(bps.map(function (e) { return e.bpSystolic; })).toFixed(0) + "/" + avg(bps.map(function (e) { return e.bpDiastolic; })).toFixed(0) + " mmHg (" + bps.length + " readings)\n";
      var hbp = bps.filter(function (e) { return e.bpSystolic > 140 || e.bpDiastolic > 90; }).length;
      if (hbp) ctx += "  Elevated BP (>140/90): " + hbp + " readings\n";
    }
    if (spo2s.length) {
      ctx += "  SpO2: avg " + avg(spo2s.map(function (e) { return e.spo2; })).toFixed(0) + "% (" + spo2s.length + " readings)\n";
      var lsp = spo2s.filter(function (e) { return e.spo2 < 95; }).length;
      if (lsp) ctx += "  Low SpO2 (<95%): " + lsp + " readings\n";
    }
    if (topSyms.length) ctx += "  Recurring symptoms: " + topSyms.map(function (k) { return k + " (" + symMap[k] + "×)"; }).join(", ") + "\n";

    if (analysis.anomalies && analysis.anomalies.length) {
      ctx += "\nFLAGGED BY SYSTEM:\n";
      analysis.anomalies.slice(0, 6).forEach(function (a) { ctx += "  - " + a.message + "\n"; });
    }
    if (analysis.correlations && analysis.correlations.length) {
      ctx += "\nPATTERNS DETECTED:\n";
      analysis.correlations.slice(0, 5).forEach(function (c) { ctx += "  - " + c + "\n"; });
    }

    ctx += "\nRECENT 7 ENTRIES (newest first):\n";
    sorted.slice(-7).reverse().forEach(function (e) {
      ctx += "  " + window._ctI.formatDateShort(e.timestamp) + ": pain " + e.pain + "/10";
      if (e.mood) ctx += ", mood: " + e.mood;
      if (e.temperature != null) ctx += ", temp: " + e.temperature + "°C";
      if (e.heartRate != null) ctx += ", HR: " + e.heartRate + " bpm";
      if (e.sleepHours != null) ctx += ", sleep: " + e.sleepHours + "h";
      if (e.bpSystolic != null) ctx += ", BP: " + e.bpSystolic + "/" + e.bpDiastolic;
      if (e.spo2 != null) ctx += ", SpO2: " + e.spo2 + "%";
      if (e.symptoms && e.symptoms.length) ctx += ", symptoms: " + e.symptoms.join(", ");
      if (e.notes) ctx += ', notes: "' + e.notes.slice(0, 80) + (e.notes.length > 80 ? "…" : "") + '"';
      ctx += "\n";
    });

    ctx += "\nUSER QUESTION: " + question;
    return ctx;
  }
  window._ct.buildChatPrompt = buildChatPrompt;

  // Vital danger detection — checks latest entry and renders an alert card
  function renderVitalAlert(entries) {
    var card = document.getElementById("vital-alert-card");
    if (!card) return;
    if (!entries || !entries.length) { card.classList.add("hidden"); return; }

    var sorted = entries.slice().sort(function (a, b) { return new Date(b.timestamp) - new Date(a.timestamp); });
    var e = sorted[0];
    var alerts = [];

    if (e.spo2 != null) {
      if (e.spo2 < 90) alerts.push({ level: "emergency", msg: "Blood oxygen is critically low (" + e.spo2 + "%). Call emergency services immediately if you feel unwell or short of breath." });
      else if (e.spo2 < 94) alerts.push({ level: "urgent", msg: "Blood oxygen is below normal (" + e.spo2 + "%). Rest completely, stop any activity, and contact your doctor today." });
    }
    if (e.bpSystolic != null) {
      if (e.bpSystolic >= 180 || e.bpDiastolic >= 120)
        alerts.push({ level: "emergency", msg: "Blood pressure is in the hypertensive crisis range (" + e.bpSystolic + "/" + e.bpDiastolic + " mmHg). Seek emergency care now." });
      else if (e.bpSystolic >= 160 || e.bpDiastolic >= 100)
        alerts.push({ level: "urgent", msg: "Blood pressure is significantly elevated (" + e.bpSystolic + "/" + e.bpDiastolic + " mmHg). Contact your doctor today." });
      else if (e.bpSystolic >= 140 || e.bpDiastolic >= 90)
        alerts.push({ level: "warning", msg: "Blood pressure is above normal (" + e.bpSystolic + "/" + e.bpDiastolic + " mmHg). Mention this at your next appointment." });
    }
    if (e.heartRate != null) {
      if (e.heartRate > 130) alerts.push({ level: "urgent", msg: "Heart rate is very high (" + e.heartRate + " bpm). Rest now. If it doesn't settle in 15 minutes or you feel unwell, seek help." });
      else if (e.heartRate < 45) alerts.push({ level: "urgent", msg: "Heart rate is very low (" + e.heartRate + " bpm). If you feel dizzy, faint, or short of breath, call for help." });
    }
    if (e.temperature != null) {
      if (e.temperature >= 39.5) alerts.push({ level: "urgent", msg: "High fever (" + e.temperature + "°C). Rest and stay hydrated — contact your doctor, especially if other symptoms are present." });
      else if (e.temperature >= 38.5) alerts.push({ level: "warning", msg: "Elevated temperature (" + e.temperature + "°C). Rest, hydrate, and monitor over the next few hours." });
    }
    if (e.symptoms) {
      var hasCT = e.symptoms.indexOf("chest-tightness") !== -1;
      var hasSOB = e.symptoms.indexOf("shortness-of-breath") !== -1;
      if (hasCT && hasSOB)
        alerts.push({ level: "emergency", msg: "Chest tightness and shortness of breath reported together. This combination can be a medical emergency — call emergency services now." });
      else if (hasCT && e.pain >= 7)
        alerts.push({ level: "urgent", msg: "Chest tightness with severe pain (" + e.pain + "/10). If this is new or worsening, seek medical attention immediately." });
    }

    if (!alerts.length) { card.classList.add("hidden"); return; }

    var top = alerts.find(function (a) { return a.level === "emergency"; }) ||
      alerts.find(function (a) { return a.level === "urgent"; }) || alerts[0];
    var icon = { emergency: "🚨", urgent: "⚠️", warning: "💛" }[top.level];
    var label = { emergency: "Emergency Alert", urgent: "Health Alert", warning: "Notice" }[top.level];

    card.className = "card vital-alert-card vital-alert-" + top.level;
    card.innerHTML = '<div class="vital-alert-inner">' +
      '<div class="vital-alert-icon">' + icon + '</div>' +
      '<div class="vital-alert-body">' +
      '<strong class="vital-alert-title">' + label + '</strong>' +
      '<p class="vital-alert-msg">' + window._ctI.escapeHtml(top.msg) + '</p>' +
      '<p class="vital-alert-disclaimer">This is not a diagnosis — always consult a healthcare professional.</p>' +
      '</div></div>';
    card.classList.remove("hidden");
  }
  window._ct.renderVitalAlert = renderVitalAlert;

  // Chain vital alert into the refresh cycle (uses hookRefresh so it patches the IIFE-local refreshAll)
  window._ctI.hookRefresh(function (entries) {
    renderVitalAlert(entries || window._ctI.loadEntries());
  });





  ///===============================================================
  //Health Companion Chat — AI assistant for user questions
  //===============================================================
  var _chatPanel = document.getElementById("chat-panel");
  var _chatFab = document.getElementById("chat-fab");
  var _chatClose = document.getElementById("chat-close");
  var _chatMsgs = document.getElementById("chat-messages");
  var _chatInput = document.getElementById("chat-input");
  var _chatSend = document.getElementById("chat-send");

  function _chatAppend(role, text) {
    if (!_chatMsgs) return;
    var div = document.createElement("div");
    div.className = "chat-msg chat-msg-" + role;
    if (role === "ai") {
      div.innerHTML = '<span class="chat-avatar">❤️</span><div class="chat-bubble">' + text.replace(/\n/g, "<br>") + "</div>";
    } else {
      div.innerHTML = "<div class=\"chat-bubble\">" + text + "</div>";
    }
    _chatMsgs.appendChild(div);
    _chatMsgs.scrollTop = _chatMsgs.scrollHeight;
  }


  function _chatThinkingShow() {
    if (!_chatMsgs) return;
    var div = document.createElement("div");
    div.className = "chat-msg chat-msg-ai";
    div.id = "ct-thinking";
    div.innerHTML = '<span class="chat-avatar">❤️</span><div class="chat-bubble chat-thinking"><span></span><span></span><span></span></div>';
    _chatMsgs.appendChild(div);
    _chatMsgs.scrollTop = _chatMsgs.scrollHeight;
  }

  function _chatThinkingHide() {
    var el = document.getElementById("ct-thinking");
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function _chatDoSend(q) {
    if (!q || !q.trim()) return;
    q = q.trim();

    var sug = document.querySelector(".chat-suggested");
    if (sug) sug.style.display = "none";
    var wel = document.querySelector(".chat-welcome");
    if (wel) wel.remove();

    _chatAppend("user", q);
    if (_chatInput) _chatInput.value = "";

    var apiKey = window._ct && window._ct.getApiKey ? window._ct.getApiKey() : "";
    if (!apiKey) {
      _chatAppend("ai", "Chat needs a Groq API key. You are in demo mode — activate with your key to use AI chat.");
      return;
    }
    if (!window._ct || !window._ct.callGroq) {
      _chatAppend("ai", "Chat isn't ready yet. Please refresh the page.");
      return;
    }

    _chatThinkingShow();

    var entries = window._ct.loadEntries();
    var analysis = entries.length ? window._ct.analyzeEntries(entries) : {};
    var prompt = window._ct.buildChatPrompt(q, entries, analysis);

    window._ct.callGroq(window._ct.getApiKey(), window._ct.chatSystemPrompt, prompt)
      .then(function (text) {
        _chatThinkingHide();
        _chatAppend("ai", text);
      })
      .catch(function () {
        _chatThinkingHide();
        _chatAppend("ai", "Couldn't connect right now. Check your API key and try again.");
      });
  }

  if (_chatFab) _chatFab.addEventListener("click", function () { if (_chatPanel) { _chatPanel.classList.remove("hidden"); if (_chatInput) _chatInput.focus(); } });
  if (_chatClose) _chatClose.addEventListener("click", function () { if (_chatPanel) _chatPanel.classList.add("hidden"); });
  if (_chatSend) _chatSend.addEventListener("click", function () { _chatDoSend(_chatInput ? _chatInput.value : ""); });
  if (_chatInput) _chatInput.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); _chatDoSend(_chatInput.value); } });

  document.querySelectorAll(".chat-chip").forEach(function (chip) {
    chip.addEventListener("click", function () {
      var q = this.getAttribute("data-q");
      if (_chatInput) _chatInput.value = q;
      _chatDoSend(q);
    });
  });

  // ================================================================
  // TEXT SIZE (accessibility)
  // ================================================================
  (function () {
    var KEY = "caretrack_text_size";
    var btns = document.querySelectorAll(".text-size-btn");
    if (!btns.length) return;
    function apply(size) {
      document.body.classList.remove("text-large", "text-xlarge");
      if (size === "large") document.body.classList.add("text-large");
      else if (size === "xlarge") document.body.classList.add("text-xlarge");
      btns.forEach(function (b) {
        b.classList.toggle("active", b.getAttribute("data-size") === size);
      });
    }
    apply(localStorage.getItem(KEY) || "normal");
    btns.forEach(function (b) {
      b.addEventListener("click", function () {
        var size = b.getAttribute("data-size");
        localStorage.setItem(KEY, size);
        apply(size);
      });
    });
  })();

  // ================================================================
  // EMERGENCY CONTACT (save + dashboard display + call button)
  // ================================================================
  (function () {
    var NAME_KEY = "caretrack_emergency_name";
    var PHONE_KEY = "caretrack_emergency_phone";
    var nameInput = document.getElementById("emergency-name");
    var phoneInput = document.getElementById("emergency-phone");
    var saveBtn = document.getElementById("save-emergency-btn");
    var display = document.getElementById("emergency-name-display");
    var callBtn = document.getElementById("emergency-call-btn");

    function render() {
      var name = localStorage.getItem(NAME_KEY) || "";
      var phone = localStorage.getItem(PHONE_KEY) || "";
      if (nameInput && !nameInput.value) nameInput.value = name;
      if (phoneInput && !phoneInput.value) phoneInput.value = phone;
      if (display) {
        display.textContent = name
          ? name + (phone ? " · " + phone : "")
          : "Not set — add in Settings";
      }
      if (callBtn) {
        if (phone) { callBtn.href = "tel:" + phone; callBtn.classList.remove("hidden"); }
        else { callBtn.classList.add("hidden"); }
      }
    }
    render();
    if (saveBtn) {
      saveBtn.addEventListener("click", function () {
        localStorage.setItem(NAME_KEY, nameInput ? nameInput.value.trim() : "");
        localStorage.setItem(PHONE_KEY, phoneInput ? phoneInput.value.trim() : "");
        render();
        saveBtn.textContent = "✓ Saved";
        setTimeout(function () { saveBtn.textContent = "Save Emergency Contact"; }, 1500);
      });
    }
  })();

  // ================================================================
  // VOICE NOTE (Web Speech API → appends to Notes)
  // ================================================================
  (function () {
    var btn = document.getElementById("voice-note-btn");
    var status = document.getElementById("voice-note-status");
    var notes = document.getElementById("notes");
    if (!btn) return;
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      btn.disabled = true;
      btn.style.opacity = "0.5";
      if (status) status.textContent = "Voice input isn't supported in this browser";
      return;
    }
    var recog = new SR();
    recog.lang = "en-US";
    recog.interimResults = false;
    recog.continuous = false;
    var listening = false;
    recog.onresult = function (e) {
      var text = "";
      for (var i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      if (notes) notes.value = (notes.value ? notes.value.trim() + " " : "") + text;
      if (status) status.textContent = "✓ Added to notes";
    };
    recog.onerror = function () { if (status) status.textContent = "Didn't catch that — try again"; };
    recog.onend = function () {
      listening = false;
      btn.textContent = "🎤 Tap to Speak";
      btn.classList.remove("recording");
    };
    btn.addEventListener("click", function () {
      if (listening) { recog.stop(); return; }
      try {
        recog.start();
        listening = true;
        btn.textContent = "⏹ Listening… tap to stop";
        btn.classList.add("recording");
        if (status) status.textContent = "Listening…";
      } catch (_) { }
    });
  })();

  // ================================================================
  // GUIDED BREATHING (4-7-8 technique)
  // ================================================================
  (function () {
    var openBtn = document.getElementById("open-breathing-btn");
    var modal = document.getElementById("breathing-modal");
    var closeBtn = document.getElementById("breathing-close");
    var startBtn = document.getElementById("breathing-start-btn");
    var stopBtn = document.getElementById("breathing-stop-btn");
    var ring = document.getElementById("breathing-ring");
    var phaseEl = document.getElementById("breathing-phase");
    var countEl = document.getElementById("breathing-count");
    var cycleEl = document.getElementById("breathing-cycle-num");
    if (!openBtn || !modal) return;

    var timer = null, tick = null;
    var phases = [
      { name: "Breathe in…", secs: 4, cls: "inhale" },
      { name: "Hold", secs: 7, cls: "hold" },
      { name: "Breathe out…", secs: 8, cls: "exhale" },
    ];
    var totalCycles = 4;

    function stopTimers() {
      if (timer) clearTimeout(timer);
      if (tick) clearInterval(tick);
      timer = null; tick = null;
    }
    function reset() {
      stopTimers();
      if (ring) ring.className = "breathing-ring";
      if (phaseEl) phaseEl.textContent = "Press Start to begin";
      if (countEl) countEl.textContent = "--";
      if (cycleEl) cycleEl.textContent = "0";
      if (startBtn) startBtn.classList.remove("hidden");
      if (stopBtn) stopBtn.classList.add("hidden");
    }
    function finish() {
      stopTimers();
      if (phaseEl) phaseEl.textContent = "Well done 🌿 You should feel calmer.";
      if (countEl) countEl.textContent = "✓";
      if (ring) ring.className = "breathing-ring";
      if (startBtn) startBtn.classList.remove("hidden");
      if (stopBtn) stopBtn.classList.add("hidden");
    }
    function runCycle(cycle) {
      if (cycle > totalCycles) { finish(); return; }
      if (cycleEl) cycleEl.textContent = cycle;
      var pi = 0;
      function runPhase() {
        var ph = phases[pi];
        if (phaseEl) phaseEl.textContent = ph.name;
        if (ring) ring.className = "breathing-ring " + ph.cls;
        var remaining = ph.secs;
        if (countEl) countEl.textContent = remaining;
        if (tick) clearInterval(tick);
        tick = setInterval(function () {
          remaining--;
          if (countEl) countEl.textContent = remaining > 0 ? remaining : 0;
        }, 1000);
        timer = setTimeout(function () {
          clearInterval(tick);
          pi++;
          if (pi < phases.length) runPhase();
          else runCycle(cycle + 1);
        }, ph.secs * 1000);
      }
      runPhase();
    }
    function start() {
      stopTimers();
      if (startBtn) startBtn.classList.add("hidden");
      if (stopBtn) stopBtn.classList.remove("hidden");
      runCycle(1);
    }

    openBtn.addEventListener("click", function () { reset(); modal.classList.remove("hidden"); });
    if (closeBtn) closeBtn.addEventListener("click", function () { reset(); modal.classList.add("hidden"); });
    modal.addEventListener("click", function (e) { if (e.target === modal) { reset(); modal.classList.add("hidden"); } });
    if (startBtn) startBtn.addEventListener("click", start);
    if (stopBtn) stopBtn.addEventListener("click", reset);
  })();

  // Show vital alert on page load if entries exist
  try {
    var _ie = JSON.parse(localStorage.getItem("caretrack_entries") || "[]");
    if (_ie.length && window._ct && window._ct.renderVitalAlert) window._ct.renderVitalAlert(_ie);
  } catch (_) { }


  //===
  //==Small Enhancements which are extra JUST IN CASEEE
  //===


  (function () {
    var notes = document.getElementById("notes");
    if (!notes) return;
    var KEY = "caretrack_notes_draft";
    var saved = localStorage.getItem(KEY);
    if (saved && !notes.value) notes.value = saved;
    notes.addEventListener("input", function () {
      localStorage.setItem(KEY, notes.value);
    });
    var form = document.getElementById("entry-form");
    if (form) form.addEventListener("submit", function () {
      localStorage.removeItem(KEY);
    });
  })();


  //live character counter under the notes box (not needed but helpful for users to know how much they are typing)

  (function () {
    var notes = document.getElementById("notes");
    if (!notes) return;
    var counter = document.createElement("div");
    counter.style.cssText = "font-size:0.78em;color:#6B7280;text-align:right;margin-top:4px";
    function update() { counter.textContent = notes.value.length + " characters"; }
    update();
    notes.addEventListener("input", update);
    notes.parentNode.appendChild(counter);
  })();

  //keyboard shorcuts: press 1,2,3,4 to jump between tabs....

  (function () {
    var order = ["dashboard", "new-entry", "history", "analytics"];
    document.addEventListener("keydown", function (e) {
      var tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (e.key >= "1" && e.key <= "4") {
        var tab = document.querySelector('[data-tab="' + order[+e.key - 1] + '"]');
        if (tab) tab.click();
      }
    });
  })();

  //=you can auto focus the pain slider when the log for entry is opened 
  (function () {
    var tab = document.querySelector('[data-tab="new-entry"]');
    if (!tab) return;
    tab.addEventListener("click", function () {
      var el = document.getElementById("pain-level");
      if (el) setTimeout(function () { el.focus(); }, 100);
    });
  })();

  //=the floating back to the top button prolly needs html+css in 2 partsss


  (function () {
    var btn = document.getElementById("back-to-top");
    if (!btn) return;
    window.addEventListener("scroll", function () {
      if (window.scrollY > 400) btn.classList.add("show");
      else btn.classList.remove("show");
    });
    btn.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  })();

  //slim scrol progress bar at the very top of the page

  (function () {
    var bar = document.createElement("div");
    bar.style.cssText = "position:fixed;top:0;left:0;height:3px;width:0;background:linear-gradient(90deg,var(--primary),var(--accent));z-index:2000;transition:width 0.1s";
    document.body.appendChild(bar);
    window.addEventListener("scroll", function () {
      var h = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.width = (h > 0 ? (window.scrollY / h) * 100 : 0) + "%";
    });
  })();

  //Export all entries option
  (function () {
    var btn = document.getElementById("export-json-btn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var data = localStorage.getItem("caretrack_entries") || "[]";
      var blob = new Blob([data], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "caretrack-backup.json";
      a.click();
      URL.revokeObjectURL(url);


    });
  })();



  // == ESC key closes any open overlay (except the activation screen) nvm .
  (function () {
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      document.querySelectorAll(".overlay:not(.hidden)").forEach(function (m) {
        if (m.id !== "activation-screen") m.classList.add("hidden");
      });
    });
  })();

  // Always jump back to the top when switching tabs
  (function () {
    document.querySelectorAll("[data-tab]").forEach(function (t) {
      t.addEventListener("click", function () {
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });
  })();

  // Show your entry count in the browser tab title
  (function () {
    try {
      var n = JSON.parse(localStorage.getItem("caretrack_entries") || "[]").length;
      if (n > 0) document.title = "CareTrack — " + n + " entries logged";
    } catch (_) { }
  })();


})();