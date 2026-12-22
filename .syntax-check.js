const REPORT_API_BASE = String(window.ELGHALLA_API_BASE || "").trim().replace(/\/+$/, "");
    let reportLines = [
      {line:"1",status:"ACTIVE",observation:""},{line:"2",status:"ACTIVE",observation:""},
      {line:"3",status:"ACTIVE",observation:""},{line:"4",status:"ACTIVE",observation:""},
      {line:"5",status:"DESACTIVE",observation:"Stop on wooden triangles path"},
      {line:"Granulé",status:"ACTIVE",observation:""},{line:"Mondra",status:"ACTIVE",observation:""},{line:"Fil",status:"ACTIVE",observation:""}
    ];
    let faults = [{ligne:"5",panne:"توقف على مسار المثلثات الخشبية",action:"ضبط مفتاح النهاية على مسار تحرك المثلثات واختبار التشغيل",status:"تم الانتهاء"}];
    let tasks = [{task:"فحص التغذية والتوصيلات الكهربائية",done:"تم الانتهاء"}];
    let parts = [{name:"Limit Switch",specs:"24VDC / IP67",qty:"02"}];
    let qrSummaryOnly = false;
    let currentReportUrl = "";

    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));

    function createDraftReference(){
      const now = new Date();
      const date = `${String(now.getFullYear()).slice(-2)}${String(now.getMonth()+1).padStart(2,"0")}${String(now.getDate()).padStart(2,"0")}`;
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      const token = Array.from(bytes, byte => byte.toString(16).padStart(2,"0")).join("");
      return `GHL-${date}-${token}`;
    }

    function renderEditors() {
      document.getElementById("lines").innerHTML = reportLines.map((x,i) => `<div class="row-box line-grid">
        <input value="${esc(x.line)}" aria-label="اسم الخط" oninput="reportLines[${i}].line=this.value;updateCard();save()">
        <select onchange="reportLines[${i}].status=this.value;updateCard();save()"><option ${x.status === "ACTIVE" ? "selected" : ""}>ACTIVE</option><option ${x.status === "DESACTIVE" ? "selected" : ""}>DESACTIVE</option></select>
        <button class="remove" type="button" onclick="reportLines.splice(${i},1);renderEditors();updateCard();save()">×</button>
        <textarea style="grid-column:1/3" placeholder="الملاحظة" oninput="reportLines[${i}].observation=this.value;updateCard();save()">${esc(x.observation)}</textarea>
      </div>`).join("");

      document.getElementById("faults").innerHTML = faults.map((x,i) => `<div class="row-box">
        <div class="detail-grid"><input placeholder="الخط" value="${esc(x.ligne)}" oninput="faults[${i}].ligne=this.value;updateCard();save()"><input placeholder="الحالة" value="${esc(x.status)}" oninput="faults[${i}].status=this.value;updateCard();save()"><button class="remove" onclick="faults.splice(${i},1);renderEditors();updateCard();save()">×</button></div>
        <textarea style="margin-top:6px" placeholder="العطل" oninput="faults[${i}].panne=this.value;updateCard();save()">${esc(x.panne)}</textarea>
        <textarea style="margin-top:6px" placeholder="الإجراء المنفذ" oninput="faults[${i}].action=this.value;updateCard();save()">${esc(x.action)}</textarea>
      </div>`).join("");

      document.getElementById("tasks").innerHTML = tasks.map((x,i) => `<div class="row-box detail-grid"><input placeholder="المهمة" value="${esc(x.task)}" oninput="tasks[${i}].task=this.value;updateCard();save()"><input placeholder="النتيجة" value="${esc(x.done)}" oninput="tasks[${i}].done=this.value;updateCard();save()"><button class="remove" onclick="tasks.splice(${i},1);renderEditors();updateCard();save()">×</button></div>`).join("");

      document.getElementById("parts").innerHTML = parts.map((x,i) => `<div class="row-box">
        <div class="detail-grid"><input placeholder="الاسم" value="${esc(x.name)}" oninput="parts[${i}].name=this.value;updateCard();save()"><input placeholder="الكمية" value="${esc(x.qty)}" oninput="parts[${i}].qty=this.value;updateCard();save()"><button class="remove" onclick="parts.splice(${i},1);renderEditors();updateCard();save()">×</button></div>
        <input style="margin-top:6px" placeholder="المواصفات التقنية" value="${esc(x.specs)}" oninput="parts[${i}].specs=this.value;updateCard();save()">
      </div>`).join("");
    }

    function addLine(){ reportLines.push({line:"",status:"ACTIVE",observation:""});renderEditors();updateCard();save(); }
    function addFault(){ faults.push({ligne:"",panne:"",action:"",status:"تم الانتهاء"});renderEditors();updateCard();save(); }
    function addTask(){ tasks.push({task:"",done:"تم الانتهاء"});renderEditors();updateCard();save(); }
    function addPart(){ parts.push({name:"",specs:"",qty:""});renderEditors();updateCard();save(); }

    function updateCard(persist = true) {
      const company=document.getElementById("company").value.trim();
      const ref=document.getElementById("ref").value.trim();
      const datetime=document.getElementById("datetime").value.trim();
      const inspector=document.getElementById("inspector").value.trim();
      const sig=`Technicien maintenance : ${inspector}`;
      const linesHtml=reportLines.map(x=>`<tr><td>${esc(x.line||"-")}</td><td class="${x.status=== "ACTIVE"?"active":"desactive"}">${esc(x.status)}</td><td>${esc(x.observation||"-")}</td></tr>`).join("");
      const faultsHtml=qrSummaryOnly?`<tr><td colspan="4" class="empty">تفاصيل هذا القسم غير مضمنة في QR المختصر</td></tr>`:faults.length?faults.map(x=>`<tr><td>${esc(x.ligne||"-")}</td><td>${esc(x.panne||"-")}</td><td>${esc(x.action||"-")}</td><td>${esc(x.status||"-")}</td></tr>`).join(""):`<tr><td colspan="4" class="empty">لا توجد أعطال</td></tr>`;
      const tasksHtml=qrSummaryOnly?`<tr><td colspan="2" class="empty">تفاصيل هذا القسم غير مضمنة في QR المختصر</td></tr>`:tasks.length?tasks.map(x=>`<tr><td>${esc(x.task||"-")}</td><td>${esc(x.done||"-")}</td></tr>`).join(""):`<tr><td colspan="2" class="empty">لا توجد مهام إضافية</td></tr>`;
      const partsHtml=qrSummaryOnly?`<tr><td colspan="3" class="empty">تفاصيل هذا القسم غير مضمنة في QR المختصر</td></tr>`:parts.length?parts.map(x=>`<tr><td>${esc(x.name||"-")}</td><td>${esc(x.specs||"-")}</td><td>${esc(x.qty||"-")}</td></tr>`).join(""):`<tr><td colspan="3" class="empty">لا توجد قطع غيار</td></tr>`;
      document.getElementById("reportCard").innerHTML=`
        <header class="card-header"><img class="card-logo" src="./logo_elghalla.png" alt="شعار شركة الغلة"><div class="card-heading"><h2>${esc(company)}</h2><div class="card-meta">REF: ${esc(ref)} &nbsp; | &nbsp; ${esc(datetime)}</div></div></header>
        <div class="card-body"><div class="sig">${esc(sig)}</div>
          <div class="card-qr-strip${currentReportUrl ? " visible" : ""}" id="cardQrStrip"><img id="cardQrImage" alt="رمز QR للتقرير"><div><strong>وصول مباشر للتقرير الكامل</strong><span>يمكن حفظ الرابط أو مسح الرمز مرة واحدة فقط</span></div></div>
          <div class="section-title">حالة الخطوط</div><table><colgroup><col style="width:20%"><col style="width:25%"><col style="width:55%"></colgroup><thead><tr><th>الخط</th><th>الحالة</th><th>الملاحظة</th></tr></thead><tbody>${linesHtml||`<tr><td colspan="3" class="empty">لا توجد خطوط</td></tr>`}</tbody></table>
          <div class="section-title">قسم الأعطال</div><table><colgroup><col style="width:12%"><col style="width:29%"><col style="width:39%"><col style="width:20%"></colgroup><thead><tr><th>الخط</th><th>العطل</th><th>الإجراء المنفذ</th><th>الحالة النهائية</th></tr></thead><tbody>${faultsHtml}</tbody></table>
          <div class="section-title">المهام غير المرتبطة بالأعطال</div><table><colgroup><col style="width:55%"><col style="width:45%"></colgroup><thead><tr><th>المهمة</th><th>ما تم إنجازه</th></tr></thead><tbody>${tasksHtml}</tbody></table>
          <div class="section-title">جدول قطع الغيار المطلوبة</div><table><colgroup><col style="width:30%"><col style="width:50%"><col style="width:20%"></colgroup><thead><tr><th>الاسم</th><th>المواصفات التقنية</th><th>الكمية</th></tr></thead><tbody>${partsHtml}</tbody></table>
          <div class="section-title">ملاحظات</div><table><tbody><tr><td>${qrSummaryOnly?"تفاصيل هذا القسم غير مضمنة في QR المختصر":esc(document.getElementById("notes").value.trim()||"-")}</td></tr></tbody></table>
          <div class="sig bottom-sign">${esc(sig)}</div>
        </div>`;
      if (persist) save();
    }

    function save(){
      currentReportUrl = "";
      const state={company:company.value,ref:ref.value,datetime:datetime.value,inspector:inspector.value,notes:notes.value,lines:reportLines,faults,tasks,parts};
      localStorage.setItem("elghalla-daily-report",JSON.stringify(state));
    }
    function load(){
      try { const s=JSON.parse(localStorage.getItem("elghalla-daily-report")); if(!s)return; if(s.company)company.value=s.company;if(/^GHL-\d{6}-(?:[A-Fa-f0-9]{32}|[A-Za-z0-9_-]{22})$/.test(s.ref||""))ref.value=s.ref;if(s.datetime)datetime.value=s.datetime;if(s.inspector)inspector.value=s.inspector;if(s.notes)notes.value=s.notes;if(s.lines)reportLines=s.lines;if(s.faults)faults=s.faults;if(s.tasks)tasks=s.tasks;if(s.parts)parts=s.parts; } catch(e){}
    }
    function clearAll(){ if(confirm("إزالة المعطيات وبدء تقرير جديد؟")){localStorage.removeItem("elghalla-daily-report");location.reload();} }
    function syncCardQr() {
      let qrUrl = getPaddedQRDataUrl();
      const strip = document.getElementById("cardQrStrip");
      const image = document.getElementById("cardQrImage");
      if (!qrUrl && strip && image) {
        const temp = document.createElement("div");
        temp.style.position = "fixed";
        temp.style.left = "-9999px";
        document.body.appendChild(temp);
        new QRCode(temp,{text:currentReportUrl || location.href,width:420,height:420,correctLevel:QRCode.CorrectLevel.L});
        setTimeout(() => {
          const source = temp.querySelector("canvas") || temp.querySelector("img");
          if (source) {
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 468;
            const context = canvas.getContext("2d");
            context.fillStyle = "#fff";
            context.fillRect(0,0,468,468);
            context.drawImage(source,24,24,420,420);
            image.src = canvas.toDataURL("image/png");
            strip.classList.add("visible");
          }
          temp.remove();
        },100);
        return;
      }
      if (strip && image && qrUrl) {
        image.src = qrUrl;
        strip.classList.add("visible");
      }
    }
    async function downloadPDF(){
      try {
        if (!document.body.classList.contains("read-only") && !currentReportUrl) {
          const generated = await generateQR(false);
          if (!generated) return;
        }
        syncCardQr();
        await Promise.all(Array.from(document.querySelectorAll("#reportCard img"), image => image.decode()));
        const card = document.getElementById("reportCard");
        const canvas = await html2canvas(card,{
          scale:2,
          useCORS:true,
          backgroundColor:"#f8fafc",
          width:card.scrollWidth,
          height:card.scrollHeight,
          windowWidth:Math.max(card.scrollWidth, 1000)
        });
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({orientation:"portrait",unit:"mm",format:"a4",compress:true});
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        const margin = 5;
        const usableWidth = pageWidth - margin * 2;
        const sliceHeight = Math.floor(canvas.width * (pageHeight - margin * 2) / usableWidth);
        let sourceY = 0;
        let page = 0;
        while (sourceY < canvas.height) {
          if (page > 0) pdf.addPage();
          const height = Math.min(sliceHeight, canvas.height - sourceY);
          const pageCanvas = document.createElement("canvas");
          pageCanvas.width = canvas.width;
          pageCanvas.height = height;
          pageCanvas.getContext("2d").drawImage(canvas,0,sourceY,canvas.width,height,0,0,canvas.width,height);
          const imageHeight = height * usableWidth / canvas.width;
          pdf.addImage(pageCanvas.toDataURL("image/jpeg",0.92),"JPEG",margin,margin,usableWidth,imageHeight,undefined,"FAST");
          sourceY += height;
          page++;
        }
        const filename = `ELGHALLA_${document.getElementById("ref").value||"rapport"}.pdf`;
        const blob = pdf.output("blob");
        const file = new File([blob],filename,{type:"application/pdf"});
        if (navigator.canShare && navigator.canShare({files:[file]})) {
          await navigator.share({files:[file],title:"تقرير ELGHALLA",text:"التقرير اليومي بصيغة PDF"});
        } else {
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(()=>URL.revokeObjectURL(url),30000);
        }
      } catch(error) {
        alert("تعذر إنشاء ملف PDF. جرّب من متصفح حديث أو استخدم مشاركة التقرير.");
        console.error(error);
      }
    }
    async function shareReport(){
      try {
        if (!document.body.classList.contains("read-only") && !currentReportUrl) {
          const generated = await generateQR(false);
          if (!generated) return;
        }
        const shareUrl = currentReportUrl || location.href;
        if (navigator.share) {
          await navigator.share({title:`تقرير ELGHALLA — ${document.getElementById("ref").value}`,text:"فتح التقرير اليومي:",url:shareUrl});
        } else {
          await navigator.clipboard.writeText(shareUrl);
          alert("تم نسخ رابط التقرير.");
        }
      } catch(error) {
        if (!error || error.name !== "AbortError") {
          alert("تعذر مشاركة التقرير.");
          console.error(error);
        }
      }
    }
    async function downloadImage(){
      try {
        if (!currentReportUrl) {
          const generated = await generateQR(false);
          if (!generated) return;
        }
        const qrImage = document.querySelector("#qrCanvas canvas") || document.querySelector("#qrCanvas img");
        if (!qrImage) throw new Error("QR unavailable");

        const qrUrl = getPaddedQRDataUrl();
        if (!qrUrl) throw new Error("QR unavailable");
        const compact = document.createElement("div");
        compact.style.cssText = "position:relative;width:1000px;height:680px;background:#f8fafc;color:#102a43;font-family:'Segoe UI',Tahoma,Arial,sans-serif;direction:rtl;border:1px solid #d5dee9;border-radius:22px;overflow:hidden;box-shadow:0 20px 55px rgba(15,41,82,.16)";
        compact.innerHTML = `
          <div style="position:absolute;inset:0 0 auto 0;height:150px;background:linear-gradient(135deg,#102a43 0%,#173f67 100%)">
            <div style="position:absolute;top:30px;right:38px;width:6px;height:90px;border-radius:20px;background:#38bdf8"></div>
            <img src="./logo_elghalla.png" alt="شعار شركة الغلة" style="position:absolute;left:38px;top:27px;width:96px;height:96px;object-fit:contain;padding:4px;border-radius:5px;background:#fff" />
            <div style="direction:ltr;text-align:left;padding:31px 38px 25px 155px">
              <div style="font-size:32px;font-weight:800;letter-spacing:-.5px;color:#fff">${esc(document.getElementById("company").value.trim())}</div>
              <div style="margin-top:10px;font-size:17px;color:#cbd5e1">REF: ${esc(document.getElementById("ref").value.trim())} &nbsp; | &nbsp; ${esc(document.getElementById("datetime").value.trim())}</div>
            </div>
          </div>
          <div style="position:absolute;right:38px;top:190px;width:410px">
            <div style="font-size:14px;font-weight:800;color:#64748b;margin-bottom:10px;text-align:right">المسؤول</div>
            <div style="direction:ltr;text-align:left;background:#fff;border:1.5px solid #173f67;border-radius:14px;padding:17px 18px;color:#102a43;font-size:21px;font-weight:800;box-shadow:0 10px 24px rgba(15,41,82,.08)">Technicien maintenance : ${esc(document.getElementById("inspector").value.trim())}</div>
            <div style="margin-top:26px;padding:15px 18px;border-right:4px solid #38bdf8;background:#eef5fa;border-radius:10px;text-align:right;color:#475569;font-size:17px;font-weight:700">امسح رمز QR لفتح التقرير الكامل</div>
          </div>
          <div style="position:absolute;left:24px;top:165px;width:500px;height:500px;border-radius:18px;background:#fff;border:1px solid #dbe3ec;padding:16px;box-shadow:0 14px 34px rgba(15,41,82,.12)">
            <img src="${qrUrl}" style="display:block;width:468px;height:468px;object-fit:contain" />
          </div>`;
        document.body.appendChild(compact);
        await Promise.all(Array.from(compact.querySelectorAll("img"), image => image.decode()));
        const canvas = await html2canvas(compact,{scale:2,useCORS:true,backgroundColor:"#f8fafc",width:1000,height:680,windowWidth:1040,windowHeight:720});
        compact.remove();
        saveImageUrl(canvas.toDataURL("image/png",1),`ELGHALLA_${ref.value||"rapport"}.png`);
      } catch(error) {
        alert("تعذر إنشاء بطاقة PNG. استخدم زر التوليد أولًا ثم أعد المحاولة.");
        console.error(error);
      }
    }
    async function saveImageUrl(dataUrl, filename) {
      try {
        const response = await fetch(dataUrl);
        const blob = await response.blob();
        const file = new File([blob], filename, {type:"image/png"});
        if (navigator.canShare && navigator.canShare({files:[file]})) {
          await navigator.share({files:[file], title:filename});
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        window.open(url, "_blank", "noopener");
      } catch (error) {
        if (error && error.name !== "AbortError") {
          window.open(dataUrl, "_blank", "noopener");
        }
      }
    }

    function getPaddedQRDataUrl() {
      const qrImage = document.querySelector("#qrCanvas canvas") || document.querySelector("#qrCanvas img");
      if (!qrImage) return "";
      const paddedQR = document.createElement("canvas");
      paddedQR.width = paddedQR.height = 468;
      const context = paddedQR.getContext("2d");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, paddedQR.width, paddedQR.height);
      context.drawImage(qrImage, 24, 24, 420, 420);
      return paddedQR.toDataURL("image/png");
    }
    function packPayload(payload) {
      return [
        2, payload.company, payload.ref, payload.datetime, payload.inspector,
        payload.lines.map(x => [x.line, x.status === "ACTIVE" ? 1 : 0, x.observation]),
        payload.faults.map(x => [x.ligne, x.panne, x.action, x.status]),
        payload.tasks.map(x => [x.task, x.done]),
        payload.parts.map(x => [x.name, x.specs, x.qty]),
        payload.notes
      ];
    }

    function unpackPayload(packed) {
      if (!Array.isArray(packed) || !Array.isArray(packed[5])) {
        throw new Error("Unsupported QR payload");
      }
      if (packed[0] === 1 && packed.length === 6) {
        return {
          company: packed[1], ref: packed[2], datetime: packed[3], inspector: packed[4],
          lines: packed[5].map(x => ({line:x[0], status:x[1] ? "ACTIVE" : "DESACTIVE", observation:""})),
          faults: [], tasks: [], parts: [], notes: "", qrSummaryOnly: true
        };
      }
      if (packed[0] !== 2 || packed.length !== 10 ||
          !Array.isArray(packed[6]) || !Array.isArray(packed[7]) || !Array.isArray(packed[8])) {
        throw new Error("Unsupported QR payload");
      }
      return {
        company: packed[1], ref: packed[2], datetime: packed[3], inspector: packed[4],
        lines: packed[5].map(x => ({line:x[0], status:x[1] ? "ACTIVE" : "DESACTIVE", observation:x[2]})),
        faults: packed[6].map(x => ({ligne:x[0], panne:x[1], action:x[2], status:x[3]})),
        tasks: packed[7].map(x => ({task:x[0], done:x[1]})),
        parts: packed[8].map(x => ({name:x[0], specs:x[1], qty:x[2]})),
        notes: packed[9], qrSummaryOnly: false
      };
    }

    async function encodePayload(obj) {
      const raw = new TextEncoder().encode(JSON.stringify(packPayload(obj)));
      let compressed = raw;
      let prefix = "";
      if (window.CompressionStream) {
        const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream("gzip"));
        compressed = new Uint8Array(await new Response(stream).arrayBuffer());
        prefix = "z";
      }
      let binary = "";
      compressed.forEach(b => binary += String.fromCharCode(b));
      return prefix + btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
    }

    async function decodePayload(encoded) {
      const prefix = encoded.startsWith("z") ? "z" : "";
      if (prefix) encoded = encoded.slice(1);
      encoded = encoded.replace(/-/g,"+").replace(/_/g,"/");
      while (encoded.length % 4) encoded += "=";
      const binary = atob(encoded);
      let bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
      if (prefix && window.DecompressionStream) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
        bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      }
      const payload = JSON.parse(new TextDecoder("utf-8").decode(bytes));
      return Array.isArray(payload) ? unpackPayload(payload) : payload;
    }

    async function generateQR(showBox = true){
      updateCard();
      const qrContainer = document.getElementById("qrCanvas");
      const qrInfo = document.getElementById("qrInfo");
      qrContainer.innerHTML = "";
      document.getElementById("qrLink").innerHTML = "";
      currentReportUrl = "";
      if (showBox) {
        document.getElementById("qrBox").style.display = "block";
        qrInfo.textContent = "جارٍ حفظ التقرير وإنشاء رابط قصير...";
        qrInfo.style.color = "#dbeafe";
      }
      if (!REPORT_API_BASE) {
        const message = "لم يتم إعداد رابط API بعد. أكمل إعداد Cloudflare ثم حدّث api-config.js.";
        if (showBox) {
          qrInfo.textContent = message;
          qrInfo.style.color = "#fecaca";
        }
        alert(message);
        return false;
      }

      const payload = {
        company: document.getElementById("company").value.trim(),
        ref: document.getElementById("ref").value.trim(),
        datetime: document.getElementById("datetime").value.trim(),
        inspector: document.getElementById("inspector").value.trim(),
        lines: reportLines.map(x => ({
          line:String(x.line ?? ""), status:x.status === "ACTIVE" ? "ACTIVE" : "DESACTIVE",
          observation:String(x.observation ?? "")
        })),
        faults: faults.map(x => ({
          ligne:String(x.ligne ?? ""), panne:String(x.panne ?? ""),
          action:String(x.action ?? ""), status:String(x.status ?? "")
        })),
        tasks: tasks.map(x => ({task:String(x.task ?? ""), done:String(x.done ?? "")})),
        parts: parts.map(x => ({name:String(x.name ?? ""), specs:String(x.specs ?? ""), qty:String(x.qty ?? "")})),
        notes: document.getElementById("notes").value.trim()
      };

      try {
        const response = await fetch(`${REPORT_API_BASE}/reports`, {
          method:"POST",
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify(payload)
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
        if (!/^[A-Za-z0-9_-]{22}$/.test(result.id || "")) {
          throw new Error("Invalid report ID received from API");
        }
        if (typeof result.ref !== "string" || !/^GHL-\d{6}-[A-Za-z0-9_-]{22}$/.test(result.ref)) {
          throw new Error("Invalid report reference received from API");
        }

        document.getElementById("ref").value = result.ref;
        updateCard(false);
        save();
        const base = location.href.split("#")[0].split("?")[0];
        const reportUrl = `${base}#r=${result.id}`;
        new QRCode(qrContainer, {text:reportUrl, width:420, height:420, correctLevel:QRCode.CorrectLevel.L});
        currentReportUrl = reportUrl;
        setTimeout(syncCardQr, 100);
        if (showBox) {
          qrInfo.textContent = "التقرير محفوظ؛ هذا الرمز يحتوي رابطاً قصيراً فقط.";
          setTimeout(() => {
            const downloadUrl = getPaddedQRDataUrl();
            if (downloadUrl) {
              document.getElementById("qrLink").innerHTML = `<button type="button" style="background:#7c3aed;color:#fff;width:100%" onclick="saveImageUrl('${downloadUrl}','QR_ELGHALLA_${result.ref}.png')">تحميل QR PNG</button>`;
            }
          }, 100);
        }
        return true;
      } catch(error) {
        currentReportUrl = "";
        const detail = error instanceof Error ? error.message : String(error);
        const message = "تعذر حفظ التقرير أو إنشاء QR. تحقق من إعداد API والاتصال ثم أعد المحاولة.";
        if (showBox) {
          qrInfo.textContent = message;
          qrInfo.style.color = "#fecaca";
        }
        alert(message);
        console.error(detail);
        return false;
      }
    }

    function applyReportPayload(payload, summaryOnly = false) {
      if (!payload || !Array.isArray(payload.lines) || !Array.isArray(payload.faults) ||
          !Array.isArray(payload.tasks) || !Array.isArray(payload.parts)) {
        throw new Error("Invalid report payload");
      }
      reportLines = payload.lines;
      faults = payload.faults;
      tasks = payload.tasks;
      parts = payload.parts;
      document.getElementById("company").value = payload.company || "";
      document.getElementById("ref").value = payload.ref || "";
      document.getElementById("datetime").value = payload.datetime || "";
      document.getElementById("inspector").value = payload.inspector || "R.Belguidoum";
      document.getElementById("notes").value = payload.notes || "";
      qrSummaryOnly = summaryOnly;
      renderEditors();
      updateCard(false);
    }

    async function loadReportFromHash(){
      const hash = location.hash || "";
      const reportMatch = hash.match(/^#(?:report|r)=([A-Za-z0-9_-]{22}|[a-f0-9]{32})$/);
      if (reportMatch) {
        document.body.classList.add("read-only");
        document.getElementById("reportCard").innerHTML = `<div class="card-body"><div class="empty">جارٍ تحميل التقرير...</div></div>`;
        if (!REPORT_API_BASE) {
          document.getElementById("reportCard").innerHTML = `<div class="card-body"><div class="empty">خدمة التقارير غير مُعدة حالياً.</div></div>`;
          return true;
        }
        try {
          const response = await fetch(`${REPORT_API_BASE}/reports/${reportMatch[1]}`);
          if (response.status === 404) throw new Error("التقرير غير موجود أو حُذف.");
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const result = await response.json();
          currentReportUrl = location.href;
          applyReportPayload(result.report, false);
          setTimeout(syncCardQr,150);
        } catch(error) {
          const message = error instanceof Error && error.message.startsWith("التقرير غير موجود")
            ? error.message
            : "تعذر تحميل التقرير. تحقق من الاتصال بخدمة التقارير.";
          document.getElementById("reportCard").innerHTML = `<div class="card-body"><div class="empty">${esc(message)}</div></div>`;
          console.error(error);
        }
        return true;
      }

      const refMatch = hash.match(/^#ref=(.+)$/);
      if (refMatch) {
        alert("هذا الرابط قديم ولا يحتوي بيانات تقرير محددة. انشئ QR جديدًا للتقرير الحالي.");
        return false;
      }

      const compactMatch = hash.match(/^#d=(.+)$/);
      const legacyMatch = hash.match(/^#r=([^\.]+)\.(.+)$/);
      if (!compactMatch && !legacyMatch) return false;
      try {
        const payload = await decodePayload(compactMatch ? compactMatch[1] : legacyMatch[2]);
        if (legacyMatch && (!payload.report_id || payload.report_id !== decodeURIComponent(legacyMatch[1]))) {
          throw new Error("QR report identity mismatch");
        }
        document.body.classList.add("read-only");
        applyReportPayload(payload, payload.qrSummaryOnly === true);
        return true;
      } catch(error) {
        alert("تعذر قراءة بيانات هذا الباركود.");
        return false;
      }
    }

    window.addEventListener("hashchange", async () => {
      if (location.hash.startsWith("#report=") || location.hash.startsWith("#ref=") || location.hash.startsWith("#r=") || location.hash.startsWith("#d=")) {
        const found = await loadReportFromHash();
        if (!found) {
          document.body.classList.remove("read-only");
          qrSummaryOnly = false;
        }
      } else {
        document.body.classList.remove("read-only");
        qrSummaryOnly = false;
        currentReportUrl = "";
        load();
        renderEditors();
        updateCard();
      }
    });

    document.getElementById("ref").value = createDraftReference();
    ["company","datetime","inspector","notes"].forEach(id=>document.getElementById(id).addEventListener("input",()=>{updateCard();save();}));
    loadReportFromHash().then(found => { if (!found) { load(); } renderEditors(); updateCard(); });
  
