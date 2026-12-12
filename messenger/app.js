// ============================================================
// NOVA MESSENGER - COMPLETE APP.JS
// Phone + OTP + Contacts + Chat + Voice + Nova AI
// + NOVA JUMP GAME
// ============================================================

const API = "https://desktop-sdv4b5n.tailecdbde.ts.net";

let token = localStorage.getItem("nova_token");
let me = null;
let users = [];
let contacts = [];
let selected = null;
let socket = null;

let typingTimer = null;

let speechRecognition = null;
let speechListening = false;

let mediaRecorder = null;
let mediaStream = null;
let audioChunks = [];
let recordingVoice = false;

let onlineUserIds = new Set();

let novaJumpOverlay = null;


// ============================================================
// HELPERS
// ============================================================

function $(id){
    return document.getElementById(id);
}

function escapeHtml(value){

    return String(value ?? "").replace(
        /[&<>"']/g,
        character => ({
            "&":"&amp;",
            "<":"&lt;",
            ">":"&gt;",
            '"':"&quot;",
            "'":"&#039;"
        })[character]
    );

}

function showMessage(text,type=""){

    const el = $("authMessage");

    if(!el) return;

    el.textContent = text || "";

    el.className =
        "auth-message " + type;

}

function normalizePhone(phone){

    if(!phone) return "";

    let value =
        String(phone)
        .trim()
        .replace(/[\s\-().]/g,"");

    if(value.startsWith("0098")){

        value =
            "+" + value.substring(2);

    }else if(value.startsWith("98")){

        value =
            "+" + value;

    }else if(value.startsWith("09")){

        value =
            "+98" + value.substring(1);

    }

    return value;

}

function validIranPhone(phone){

    return /^\+989\d{9}$/.test(
        normalizePhone(phone)
    );

}


// ============================================================
// API
// ============================================================

async function api(path,options={}){

    const controller =
        new AbortController();

    const timeout =
        setTimeout(
            () => controller.abort(),
            15000
        );

    try{

        const headers = {

            ...(token
                ? {
                    Authorization:
                        "Bearer " + token
                }
                : {}),

            ...(options.headers || {})

        };

        if(
            !(options.body instanceof FormData)
        ){

            headers["Content-Type"] =
                "application/json";

        }

        const response =
            await fetch(
                API + path,
                {
                    ...options,
                    headers,
                    signal:controller.signal
                }
            );

        const data =
            await response
                .json()
                .catch(() => ({}));

        if(!response.ok){

            throw new Error(
                data.error ||
                data.message ||
                `Server error: ${response.status}`
            );

        }

        return data;

    }catch(error){

        if(
            error.name ===
            "AbortError"
        ){

            throw new Error(
                "Nova server did not respond."
            );

        }

        throw error;

    }finally{

        clearTimeout(timeout);

    }

}


// ============================================================
// AUTH
// ============================================================

function buildAuthUI(){

    const auth = $("auth");

    if(!auth) return;

    auth.innerHTML = `

        <div class="nova-auth-box">

            <div class="nova-auth-logo">
            </div>

            <h1>Nova</h1>

            <p class="nova-auth-subtitle">
                Messenger
            </p>

            <div id="phoneStep">

                <h2>Welcome to Nova</h2>

                <p>
                    Enter your mobile number
                </p>

                <input
                    id="phoneInput"
                    type="tel"
                    inputmode="tel"
                    autocomplete="tel"
                    placeholder="0912 123 4567"
                >

                <button
                    id="sendOtpBtn"
                    type="button"
                >
                    Send OTP
                </button>

            </div>

            <div id="otpStep" hidden>

                <h2>
                    Verify your number
                </h2>

                <p id="otpPhoneText"></p>

                <input
                    id="otpInput"
                    type="text"
                    inputmode="numeric"
                    maxlength="6"
                    placeholder="123456"
                >

                <input
                    id="displayNameInput"
                    type="text"
                    maxlength="100"
                    placeholder="Your name"
                >

                <button
                    id="verifyOtpBtn"
                    type="button"
                >
                    Verify & Continue
                </button>

                <button
                    id="backPhoneBtn"
                    type="button"
                    class="secondary-btn"
                >
                    Change number
                </button>

                <button
                    id="resendOtpBtn"
                    type="button"
                    class="secondary-btn"
                >
                    Resend OTP
                </button>

            </div>

            <div
                id="authMessage"
                class="auth-message"
            ></div>

        </div>

    `;

    setupAuthEvents();

}


function setupAuthEvents(){

    const phoneInput =
        $("phoneInput");

    const otpInput =
        $("otpInput");

    phoneInput?.addEventListener(
        "input",
        () => {

            phoneInput.value =
                phoneInput.value
                .replace(/[^0-9+]/g,"");

        }
    );

    otpInput?.addEventListener(
        "input",
        () => {

            otpInput.value =
                otpInput.value
                .replace(/\D/g,"")
                .slice(0,6);

        }
    );

    $("sendOtpBtn")
        ?.addEventListener(
            "click",
            sendOTP
        );

    $("verifyOtpBtn")
        ?.addEventListener(
            "click",
            verifyOTP
        );

    $("backPhoneBtn")
        ?.addEventListener(
            "click",
            showPhoneStep
        );

    $("resendOtpBtn")
        ?.addEventListener(
            "click",
            sendOTP
        );

}


function showPhoneStep(){

    $("phoneStep").hidden = false;

    $("otpStep").hidden = true;

    showMessage("");

    $("phoneInput")?.focus();

}


function showOtpStep(phone){

    $("phoneStep").hidden = true;

    $("otpStep").hidden = false;

    $("otpPhoneText").textContent =
        "Code sent to " + phone;

    $("otpInput")?.focus();

}


async function sendOTP(){

    const input =
        $("phoneInput");

    if(!input) return;

    const phone =
        normalizePhone(
            input.value
        );

    if(!validIranPhone(phone)){

        showMessage(
            "Enter a valid Iranian mobile number.",
            "error"
        );

        return;

    }

    const button =
        $("sendOtpBtn");

    button.disabled = true;

    button.textContent =
        "Sending...";

    try{

        const data =
            await api(
                "/api/otp/send",
                {
                    method:"POST",
                    body:JSON.stringify({
                        phone
                    })
                }
            );

        if(!data.ok){

            throw new Error(
                data.error ||
                "Could not send OTP."
            );

        }

        localStorage.setItem(
            "nova_pending_phone",
            phone
        );

        showOtpStep(phone);

        showMessage(
            "OTP sent successfully.",
            "success"
        );

    }catch(error){

        showMessage(
            error.message,
            "error"
        );

    }finally{

        button.disabled = false;

        button.textContent =
            "Send OTP";

    }

}


async function verifyOTP(){

    const phone =
        normalizePhone(
            localStorage.getItem(
                "nova_pending_phone"
            ) ||
            $("phoneInput")?.value
        );

    const code =
        String(
            $("otpInput")?.value || ""
        ).trim();

    const displayName =
        String(
            $("displayNameInput")?.value || ""
        ).trim();

    if(!validIranPhone(phone)){

        showMessage(
            "Invalid phone number.",
            "error"
        );

        return;

    }

    if(!/^\d{6}$/.test(code)){

        showMessage(
            "Enter the 6-digit OTP.",
            "error"
        );

        return;

    }

    const button =
        $("verifyOtpBtn");

    button.disabled = true;

    button.textContent =
        "Verifying...";

    try{

        const data =
            await api(
                "/api/otp/verify",
                {
                    method:"POST",
                    body:JSON.stringify({
                        phone,
                        code,
                        displayName
                    })
                }
            );

        if(!data.token){

            throw new Error(
                "Server did not return a login token."
            );

        }

        token = data.token;

        localStorage.setItem(
            "nova_token",
            token
        );

        localStorage.removeItem(
            "nova_pending_phone"
        );

        me = data.user;

        if(!me){

            const result =
                await api("/api/me");

            me = result.user;

        }

        showMessenger();

    }catch(error){

        showMessage(
            error.message,
            "error"
        );

    }finally{

        button.disabled = false;

        button.textContent =
            "Verify & Continue";

    }

}


// ============================================================
// MESSENGER
// ============================================================

function showMessenger(){

    if($("auth")){
        $("auth").hidden = true;
    }

    if($("app")){
        $("app").hidden = false;
    }

    updateMyProfileUI();

    loadUsers("");

    connectSocket();

    setupSpeechButton();

    setupVoiceButton();

    setupContactsButton();

    setupNovaPayUI();

    setupNovaJump();

}


function updateMyProfileUI(){

    if(!$("me") || !me){
        return;
    }

    const name =
        me.displayName ||
        me.display_name ||
        "Nova User";

    $("me").textContent =
        `${name} ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¢ ${me.phone || ""}`;

}



// ============================================================
// NOVA PAY FRONTEND V1
// Demo wallet, transfers and transaction history
// ============================================================

let novaWalletData = null;
let novaWalletLoading = false;

function setupNovaPayUI(){

    const usersBox = $("users");
    if(!usersBox) return;

    if(!$("novaWalletBtn")){
        const walletButton = document.createElement("button");
        walletButton.id = "novaWalletBtn";
        walletButton.type = "button";
        walletButton.className = "nova-pay-side-btn";
        walletButton.textContent = "💳 کیف پول Nova";
        walletButton.addEventListener("click", openNovaWallet);
        usersBox.parentElement.insertBefore(walletButton, $("novaContactsBtn") || usersBox);
    }

    if(!$("novaCardTransferBtn")){
        const cardButton = document.createElement("button");
        cardButton.id = "novaCardTransferBtn";
        cardButton.type = "button";
        cardButton.className = "nova-pay-side-btn nova-card-side-btn";
        cardButton.textContent = "🏦 کارت‌به‌کارت";
        cardButton.addEventListener("click", showCardTransferInfo);
        usersBox.parentElement.insertBefore(cardButton, $("novaContactsBtn") || usersBox);
    }

    if(!$("novaPayModal")){
        const modal = document.createElement("div");
        modal.id = "novaPayModal";
        modal.className = "nova-pay-modal";
        modal.hidden = true;
        modal.innerHTML = `
            <div class="nova-pay-panel">
                <button type="button" class="nova-pay-close" id="novaPayClose">×</button>
                <div class="nova-pay-heading">
                    <span>💳</span>
                    <div>
                        <h2>Nova Pay</h2>
                        <p>کیف پول آزمایشی Nova</p>
                    </div>
                </div>

                <div class="nova-wallet-card">
                    <span>موجودی آزمایشی شما</span>
                    <strong id="novaWalletBalance">در حال دریافت...</strong>
                    <small>اعتبار آزمایشی؛ بدون ارزش پولی واقعی</small>
                </div>

                <div class="nova-pay-form">
                    <h3>انتقال اعتبار به کاربر Nova</h3>
                    <input id="novaReceiverPhone" type="tel"
                        placeholder="شماره موبایل گیرنده: 0912...">
                    <input id="novaTransferAmount" type="number"
                        min="1" max="5000000" step="1"
                        placeholder="مبلغ اعتبار">
                    <input id="novaTransferDescription" type="text"
                        maxlength="120" placeholder="توضیحات (اختیاری)">
                    <button type="button" id="novaTransferBtn">
                        انتقال آزمایشی
                    </button>
                    <p id="novaPayMessage" class="nova-pay-message"></p>
                </div>

                <div class="nova-history">
                    <h3>تاریخچه تراکنش‌ها</h3>
                    <div id="novaHistoryList">در حال دریافت تاریخچه...</div>
                </div>

                <p class="nova-pay-warning">
                    این کیف پول فقط آزمایشی است. هیچ پول واقعی یا انتقال بانکی انجام نمی‌شود.
                </p>
            </div>
        `;
        document.body.appendChild(modal);

        $("novaPayClose").addEventListener("click", closeNovaWallet);
        modal.addEventListener("click", event => {
            if(event.target === modal) closeNovaWallet();
        });
        $("novaTransferBtn").addEventListener("click", submitNovaTransfer);
    }
}

async function openNovaWallet(){

    setupNovaPayUI();

    const modal = $("novaPayModal");
    if(!modal) return;

    modal.hidden = false;
    document.body.classList.add("nova-pay-open");

    $("novaPayMessage").textContent = "";
    $("novaWalletBalance").textContent = "در حال دریافت...";
    $("novaHistoryList").textContent = "در حال دریافت تاریخچه...";

    await refreshNovaWallet();
}

function closeNovaWallet(){
    const modal = $("novaPayModal");
    if(modal) modal.hidden = true;
    document.body.classList.remove("nova-pay-open");
}

async function refreshNovaWallet(){

    if(novaWalletLoading) return;
    novaWalletLoading = true;

    try{
        const result = await api("/api/pay/demo/wallet");
        novaWalletData = result;

        $("novaWalletBalance").textContent =
            Number(result.balance || 0).toLocaleString("fa-IR") + " اعتبار";

        await loadNovaHistory();

    }catch(error){
        $("novaWalletBalance").textContent = "خطا در دریافت موجودی";
        $("novaPayMessage").textContent = error.message;
        $("novaPayMessage").className = "nova-pay-message error";
    }finally{
        novaWalletLoading = false;
    }
}

async function loadNovaHistory(){

    const container = $("novaHistoryList");
    if(!container) return;

    try{
        const result = await api("/api/pay/demo/history");
        const transactions = result.transactions || result.history || [];

        if(!transactions.length){
            container.innerHTML = '<div class="nova-history-empty">هنوز تراکنشی ثبت نشده است.</div>';
            return;
        }

        container.innerHTML = transactions.map(item => {

            const outgoing = String(item.sender_id) === String(me?.id);
            const amount = Number(item.amount || 0);
            const date = item.created_at || item.createdAt || "";
            const description = escapeHtml(item.description || "انتقال اعتبار");

            return `
                <div class="nova-history-item">
                    <div class="nova-history-icon">${outgoing ? "↗" : "↙"}</div>
                    <div class="nova-history-info">
                        <b>${outgoing ? "انتقال به کاربر" : "دریافت اعتبار"}</b>
                        <small>${description}</small>
                        <small>${escapeHtml(date)}</small>
                    </div>
                    <strong class="${outgoing ? "outgoing" : "incoming"}">
                        ${outgoing ? "−" : "+"}${amount.toLocaleString("fa-IR")}
                    </strong>
                </div>
            `;
        }).join("");

    }catch(error){
        container.textContent = "خطا در دریافت تاریخچه: " + error.message;
    }
}

async function submitNovaTransfer(){

    const phone = normalizePhone($("novaReceiverPhone").value);
    const amount = Number($("novaTransferAmount").value);
    const description = $("novaTransferDescription").value.trim();
    const button = $("novaTransferBtn");
    const message = $("novaPayMessage");

    message.textContent = "";
    message.className = "nova-pay-message";

    if(!validIranPhone(phone)){
        message.textContent = "شماره موبایل گیرنده معتبر نیست.";
        message.classList.add("error");
        return;
    }

    if(!Number.isSafeInteger(amount) || amount < 1 || amount > 5000000){
        message.textContent = "مبلغ باید عدد صحیح بین ۱ تا ۵٬۰۰۰٬۰۰۰ باشد.";
        message.classList.add("error");
        return;
    }

    if(!confirm("انتقال " + amount.toLocaleString("fa-IR") +
        " اعتبار آزمایشی انجام شود؟")) return;

    button.disabled = true;
    button.textContent = "در حال انتقال...";

    try{

        const key = crypto.randomUUID
            ? crypto.randomUUID()
            : "nova-" + Date.now() + "-" + Math.random().toString(16).slice(2);

        const result = await api("/api/pay/demo/transfer", {
            method: "POST",
            body: JSON.stringify({
                receiverPhone: phone,
                amount,
                description,
                idempotencyKey: key
            })
        });

        message.textContent = result.alreadyProcessed
            ? "این درخواست قبلاً ثبت شده است."
            : "انتقال آزمایشی با موفقیت ثبت شد.";

        message.classList.add("success");

        $("novaReceiverPhone").value = "";
        $("novaTransferAmount").value = "";
        $("novaTransferDescription").value = "";

        if(typeof result.balance === "number"){
            $("novaWalletBalance").textContent =
                result.balance.toLocaleString("fa-IR") + " اعتبار";
        }

        await refreshNovaWallet();

    }catch(error){

        message.textContent = error.message || "انتقال انجام نشد.";
        message.classList.add("error");

    }finally{
        button.disabled = false;
        button.textContent = "انتقال آزمایشی";
    }
}

function showCardTransferInfo(){

    alert(
        "کارت‌به‌کارت واقعی هنوز در Nova فعال نیست.\n\n" +
        "برای امنیت کاربران، شماره کارت، CVV2، رمز پویا و اطلاعات بانکی را در Nova وارد نکنید.\n\n" +
        "این قابلیت پس از بررسی مسیر بانکی و مجوزهای لازم تکمیل می‌شود. در حال حاضر انتقال اعتبار آزمایشی از کیف پول Nova امکان‌پذیر است."
    );
}

// ============================================================
// END NOVA PAY FRONTEND V1
// ============================================================


async function boot(){

    buildAuthUI();

    if(!token){

        $("auth").hidden = false;

        $("app").hidden = true;

        return;

    }

    try{

        const data =
            await api("/api/me");

        me = data.user;

        if(!me){
            throw new Error(
                "User information missing."
            );
        }

        showMessenger();

    }catch(error){

        console.error(
            "BOOT ERROR:",
            error
        );

        localStorage.removeItem(
            "nova_token"
        );

        token = null;

        me = null;

        $("auth").hidden = false;

        $("app").hidden = true;

        showMessage(
            "Your session expired. Please login again.",
            "error"
        );

    }

}


function logoutNova(){

    if(socket){

        socket.disconnect();

        socket = null;

    }

    stopSpeech();

    stopVoiceRecording();

    closeNovaJump();

    localStorage.removeItem(
        "nova_token"
    );

    localStorage.removeItem(
        "nova_pending_phone"
    );

    location.reload();

}


// ============================================================
// USERS
// ============================================================

function setupSearch(){

    $("search")
        ?.addEventListener(
            "input",
            () => {

                loadUsers(
                    $("search").value
                );

            }
        );

}


async function loadUsers(query=""){

    try{

        const data =
            await api(
                "/api/users?search=" +
                encodeURIComponent(query)
            );

        users =
            data.users || [];

        renderUsers();

    }catch(error){

        console.error(
            "USERS ERROR:",
            error
        );

    }

}


function renderUsers(){

    const container =
        $("users");

    if(!container) return;

    let html = `

        <div
            class="user nova-ai-user ${
                selected?.id === "nova-ai"
                    ? "active"
                    : ""
            }"
            data-id="nova-ai"
        >

            <div class="avatar nova-ai-avatar">
            </div>

            <div class="user-info">

                <b>Nova AI</b>

                <span>
                    AI Assistant
                </span>

            </div>

        </div>

    `;


    if(contacts.length){

        html += `
            <div class="nova-section-title">
                CONTACTS
            </div>
        `;

        html += contacts
            .map(renderUserItem)
            .join("");

    }


    html += `
        <div class="nova-section-title">
            NOVA USERS
        </div>
    `;

    html += users
        .map(renderUserItem)
        .join("");


    if(
        !users.length &&
        !contacts.length
    ){

        html += `
            <div class="empty-users">
                No Nova users found.
            </div>
        `;

    }


    container.innerHTML =
        html;


    container
        .querySelector(
            '[data-id="nova-ai"]'
        )
        ?.addEventListener(
            "click",
            selectAI
        );


    container
        .querySelectorAll(
            ".user[data-id]:not(.nova-ai-user)"
        )
        .forEach(element => {

            element.addEventListener(
                "click",
                () => {

                    const id =
                        element.dataset.id;

                    const user =
                        users.find(
                            item =>
                                String(item.id) ===
                                String(id)
                        ) ||
                        contacts.find(
                            item =>
                                String(item.id) ===
                                String(id)
                        );

                    if(user){
                        selectUser(user);
                    }

                }
            );

        });


    addNovaJumpButton();

}


function renderUserItem(user){

    const name =
        user.displayName ||
        user.display_name ||
        user.contactName ||
        user.phone ||
        "Nova User";

    const initial =
        name.charAt(0).toUpperCase() ||
        "?";

    return `

        <div
            class="user ${
                selected?.id === user.id
                    ? "active"
                    : ""
            }"
            data-id="${escapeHtml(user.id)}"
        >

            <div class="avatar">
                ${escapeHtml(initial)}
            </div>

            <div class="user-info">

                <b>
                    ${escapeHtml(name)}
                </b>

                <span>
                    ${escapeHtml(
                        user.phone || ""
                    )}
                </span>

            </div>

            <i
                class="dot ${
                    onlineUserIds.has(
                        String(user.id)
                    )
                        ? "online"
                        : ""
                }"
                id="dot-${escapeHtml(user.id)}"
            ></i>

        </div>

    `;

}


async function selectUser(user){

    closeNovaJump();

    selected = user;

    renderUsers();

    const name =
        user.displayName ||
        user.display_name ||
        user.contactName ||
        user.phone ||
        "Nova User";

    $("chatName").textContent =
        name;

    $("chatStatus").textContent =
        isUserOnline(user.id)
            ? "online"
            : "offline";

    enableComposer();

    try{

        const data =
            await api(
                "/api/messages/" +
                user.id
            );

        renderMessages(
            data.messages || []
        );

    }catch(error){

        console.error(
            "CHAT ERROR:",
            error
        );

    }

}


// ============================================================
// AI
// ============================================================

function selectAI(){

    closeNovaJump();

    selected = {
        id:"nova-ai",
        displayName:"Nova AI"
    };

    renderUsers();

    $("chatName").textContent =
        "Nova AI";

    $("chatStatus").textContent =
        "AI Assistant";

    enableComposer();

    renderAIMessages();

}


function renderAIMessages(){

    const container =
        $("messages");

    if(!container) return;

    container.innerHTML = `

        <div class="empty">

            <div class="empty-logo">
                ÃƒÂ¢Ã…â€œÃ‚Â¦
            </div>

            <h2>Nova AI</h2>

            <p>
                Ask Nova anything.
            </p>

        </div>

    `;

}


function sendToNovaAI(message){

    const container =
        $("messages");

    if(!container) return;

    const empty =
        container.querySelector(
            ".empty"
        );

    if(empty){
        empty.remove();
    }

    const userBubble =
        document.createElement("div");

    userBubble.className =
        "bubble mine";

    userBubble.innerHTML = `
        <div class="message-body">
            ${escapeHtml(message)}
        </div>
    `;

    container.appendChild(
        userBubble
    );

    const thinking =
        document.createElement("div");

    thinking.className =
        "bubble";

    thinking.innerHTML = `
        <div class="message-body">
            Nova AI is thinking...
        </div>
    `;

    container.appendChild(
        thinking
    );

    container.scrollTop =
        container.scrollHeight;


    return api(
        "/api/ai",
        {
            method:"POST",
            body:JSON.stringify({
                message
            })
        }
    )
    .then(data=>{

        thinking.remove();

        const bubble =
            document.createElement("div");

        bubble.className =
            "bubble";

        bubble.innerHTML = `
            <div class="message-body">
                ${escapeHtml(
                    data.answer ||
                    data.response ||
                    "Nova AI did not return a response."
                )}
            </div>
        `;

        container.appendChild(
            bubble
        );

        container.scrollTop =
            container.scrollHeight;

    })
    .catch(error=>{

        thinking.remove();

        const bubble =
            document.createElement("div");

        bubble.className =
            "bubble";

        bubble.innerHTML = `
            <div class="message-body">
                ${escapeHtml(
                    error.message ||
                    "Nova AI is unavailable."
                )}
            </div>
        `;

        container.appendChild(
            bubble
        );

    });

}


// ============================================================
// MESSAGES
// ============================================================

function enableComposer(){

    $("messageInput").disabled = false;

    $("sendBtn").disabled = false;

    if($("novaVoiceBtn")){
        $("novaVoiceBtn").disabled = false;
    }

}


function renderMessages(messages){

    const container =
        $("messages");

    if(!container) return;

    container.innerHTML = "";

    if(!messages.length){

        container.innerHTML = `

            <div class="empty">

                <div class="empty-logo">
                    ÃƒÂ¢Ã…â€œÃ‚Â¦
                </div>

                <h2>No messages yet</h2>

                <p>
                    Say hello ÃƒÂ°Ã…Â¸Ã¢â‚¬ËœÃ¢â‚¬Â¹
                </p>

            </div>

        `;

        return;

    }

    messages.forEach(
        addMessage
    );

    container.scrollTop =
        container.scrollHeight;

}


function addMessage(message){

    if(!selected || !me){
        return;
    }

    if(selected.id === "nova-ai"){
        return;
    }

    const senderId =
        message.sender_id ??
        message.senderId;

    const receiverId =
        message.receiver_id ??
        message.receiverId;

    const valid =
        (
            String(senderId) === String(me.id) &&
            String(receiverId) === String(selected.id)
        ) ||
        (
            String(senderId) === String(selected.id) &&
            String(receiverId) === String(me.id)
        );

    if(!valid) return;

    const container =
        $("messages");

    if(!container) return;

    const messageId =
        message.id ??
        message.message_id;

    if(messageId != null){

        if(
            container.querySelector(
                `[data-message-id="${messageId}"]`
            )
        ){
            return;
        }

    }


    const element =
        document.createElement("div");

    element.className =
        "bubble " +
        (
            String(senderId) ===
            String(me.id)
                ? "mine"
                : ""
        );

    if(messageId != null){

        element.dataset.messageId =
            messageId;

    }


    let time = "";

    if(message.created_at){

        const date =
            new Date(
                String(
                    message.created_at
                ).replace(" ","T")
            );

        if(!Number.isNaN(date.getTime())){

            time =
                date.toLocaleTimeString(
                    [],
                    {
                        hour:"2-digit",
                        minute:"2-digit"
                    }
                );

        }

    }


    const type =
        message.message_type ??
        message.messageType ??
        "";

    const mediaUrl =
        message.media_url ??
        message.mediaUrl;


    if(
        type === "voice" &&
        mediaUrl
    ){

        const audioUrl =
            mediaUrl.startsWith("http")
                ? mediaUrl
                : API +
                    (
                        mediaUrl.startsWith("/")
                            ? mediaUrl
                            : "/" + mediaUrl
                    );

        element.innerHTML = `

            <div class="voice-message">

                <span>
                    
                </span>

                <audio
                    controls
                    preload="metadata"
                    src="${escapeHtml(audioUrl)}"
                ></audio>

            </div>

            <small>
                ${escapeHtml(time)}
            </small>

        `;

    }else{

        element.innerHTML = `

            <div class="message-body">
                ${escapeHtml(
                    message.body || ""
                )}
            </div>

            <small>
                ${escapeHtml(time)}
            </small>

        `;

    }


    if(
        String(senderId) ===
        String(me.id)
    ){

        element.addEventListener(
            "contextmenu",
            event=>{

                event.preventDefault();

                if(
                    confirm(
                        "Delete this message?"
                    )
                ){

                    deleteMessage(
                        messageId
                    );

                }

            }
        );

    }


    container.appendChild(
        element
    );

    container.scrollTop =
        container.scrollHeight;

}


async function deleteMessage(id){

    if(id == null) return;

    try{

        await api(
            "/api/messages/" + id,
            {
                method:"DELETE"
            }
        );

        document
            .querySelector(
                `[data-message-id="${id}"]`
            )
            ?.remove();

    }catch(error){

        alert(
            error.message
        );

    }

}


// ============================================================
// COMPOSER
// ============================================================

function setupComposer(){

    const composer =
        $("composer");

    if(!composer) return;

    composer.addEventListener(
        "submit",
        async event=>{

            event.preventDefault();

            if(!selected) return;

            const input =
                $("messageInput");

            const body =
                input.value.trim();

            if(!body) return;

            input.value = "";

            if(
                selected.id ===
                "nova-ai"
            ){

                await sendToNovaAI(body);

                return;

            }

            try{

                await api(
                    "/api/messages",
                    {
                        method:"POST",
                        body:JSON.stringify({
                            receiverId:selected.id,
                            body
                        })
                    }
                );

            }catch(error){

                alert(
                    error.message
                );

            }

        }
    );

}


// ============================================================
// TYPING
// ============================================================

function setupTyping(){

    const input =
        $("messageInput");

    if(!input) return;

    input.addEventListener(
        "input",
        ()=>{

            if(
                !socket ||
                !selected ||
                selected.id === "nova-ai"
            ){
                return;
            }

            socket.emit(
                "typing",
                {
                    receiverId:selected.id,
                    typing:true
                }
            );

            clearTimeout(
                typingTimer
            );

            typingTimer =
                setTimeout(
                    ()=>{
                        socket.emit(
                            "typing",
                            {
                                receiverId:selected.id,
                                typing:false
                            }
                        );
                    },
                    700
                );

        }
    );

}


// ============================================================
// SOCKET
// ============================================================

function connectSocket(){

    if(
        typeof io ===
        "undefined"
    ){
        return;
    }

    if(!token) return;

    if(socket){
        socket.disconnect();
    }

    socket =
        io(
            API,
            {
                auth:{token}
            }
        );


    socket.on(
        "online:users",
        userIds=>{

            onlineUserIds =
                new Set(
                    Array.isArray(userIds)
                        ? userIds.map(String)
                        : []
                );

            renderUsers();

        }
    );


    socket.on(
        "presence",
        ({userId,online})=>{

            const id =
                String(userId);

            if(online){
                onlineUserIds.add(id);
            }else{
                onlineUserIds.delete(id);
            }

            const dot =
                $("dot-" + userId);

            if(dot){

                dot.classList.toggle(
                    "online",
                    online
                );

            }

            if(
                selected &&
                String(selected.id) === id
            ){

                $("chatStatus").textContent =
                    online
                        ? "online"
                        : "offline";

            }

        }
    );


    socket.on(
        "message:new",
        addMessage
    );

    socket.on(
        "message:sent",
        addMessage
    );


    socket.on(
        "message:deleted",
        ({id})=>{

            document
                .querySelector(
                    `[data-message-id="${id}"]`
                )
                ?.remove();

        }
    );


    socket.on(
        "typing",
        ({userId,typing})=>{

            if(
                !selected ||
                String(selected.id) !==
                String(userId)
            ){
                return;
            }

            const name =
                selected.displayName ||
                selected.display_name ||
                selected.phone ||
                "User";

            $("typing").textContent =
                typing
                    ? `${name} is typing...`
                    : "";

        }
    );

}


function isUserOnline(id){

    return onlineUserIds.has(
        String(id)
    );

}


// ============================================================
// SPEECH TO TEXT
// ============================================================

function setupSpeechButton(){

    const composer =
        $("composer");

    const input =
        $("messageInput");

    if(!composer || !input) return;

    if($("novaSpeechBtn")) return;

    const SpeechRecognition =
        window.SpeechRecognition ||
        window.webkitSpeechRecognition;

    const button =
        document.createElement("button");

    button.id =
        "novaSpeechBtn";

    button.type =
        "button";

    button.className =
        "nova-speech-btn";

    button.textContent =
        "A";

    button.title =
        "Speech to text";

    composer.insertBefore(
        button,
        input
    );


    if(!SpeechRecognition){

        button.disabled = true;

        return;

    }


    speechRecognition =
        new SpeechRecognition();

    speechRecognition.lang =
        "fa-IR";

    speechRecognition.continuous =
        true;

    speechRecognition.interimResults =
        true;


    button.onclick = ()=>{

        if(speechListening){
            stopSpeech();
        }else{
            startSpeech();
        }

    };


    speechRecognition.onstart =
        ()=>{

            speechListening = true;

            button.classList.add(
                "recording"
            );

            button.textContent =
                "ÃƒÂ¢Ã¢â‚¬â€œÃ‚Â ";

        };


    speechRecognition.onresult =
        event=>{

            let finalText = "";

            for(
                let i=event.resultIndex;
                i<event.results.length;
                i++
            ){

                const result =
                    event.results[i];

                if(result.isFinal){

                    finalText +=
                        result[0].transcript;

                }

            }

            if(finalText.trim()){

                const old =
                    input.value.trim();

                input.value =
                    old
                        ? old + " " +
                          finalText.trim()
                        : finalText.trim();

            }

        };


    speechRecognition.onend =
        ()=>{

            speechListening = false;

            button.classList.remove(
                "recording"
            );

            button.textContent =
                "A";

        };


    speechRecognition.onerror =
        ()=>{

            speechListening = false;

            button.classList.remove(
                "recording"
            );

            button.textContent =
                "A";

        };

}


function startSpeech(){

    if(!speechRecognition) return;

    try{
        speechRecognition.start();
    }catch{}

}


function stopSpeech(){

    if(!speechRecognition) return;

    try{
        speechRecognition.stop();
    }catch{}

    speechListening = false;

}


// ============================================================
// VOICE
// ============================================================

function getSupportedAudioMimeType(){

    if(
        typeof MediaRecorder ===
        "undefined"
    ){
        return "";
    }

    const types = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/ogg;codecs=opus",
        "audio/ogg",
        "audio/mp4"
    ];

    for(const type of types){

        if(
            MediaRecorder.isTypeSupported &&
            MediaRecorder.isTypeSupported(type)
        ){

            return type;

        }

    }

    return "";

}


function setupVoiceButton(){

    const composer =
        $("composer");

    if(!composer) return;

    if($("novaVoiceBtn")) return;

    if(
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
    ){
        return;
    }

    const button =
        document.createElement("button");

    button.id =
        "novaVoiceBtn";

    button.type =
        "button";

    button.className =
        "nova-voice-btn";

    button.textContent =
        "ÃƒÂ°Ã…Â¸Ã…Â½Ã‚Â¤";

    button.title =
        "Send voice message";

    composer.insertBefore(
        button,
        $("messageInput")
    );


    button.addEventListener(
        "click",
        async ()=>{

            if(recordingVoice){

                stopVoiceRecording();

            }else{

                await startVoiceRecording();

            }

        }
    );

}


async function startVoiceRecording(){

    if(!selected){

        alert(
            "First select a contact."
        );

        return;

    }

    if(
        selected.id ===
        "nova-ai"
    ){

        alert(
            "Voice messages are only available in normal chats."
        );

        return;

    }

    try{

        mediaStream =
            await navigator.mediaDevices
                .getUserMedia({
                    audio:{
                        echoCancellation:true,
                        noiseSuppression:true,
                        autoGainControl:true
                    }
                });

        audioChunks = [];

        const mimeType =
            getSupportedAudioMimeType();

        mediaRecorder =
            new MediaRecorder(
                mediaStream,
                mimeType
                    ? {mimeType}
                    : {}
            );

        recordingVoice = true;

        const button =
            $("novaVoiceBtn");

        button.textContent =
            "ÃƒÂ¢Ã‚ÂÃ‚Â¹ÃƒÂ¯Ã‚Â¸Ã‚Â";

        button.classList.add(
            "recording"
        );


        mediaRecorder.addEventListener(
            "dataavailable",
            event=>{

                if(
                    event.data &&
                    event.data.size
                ){

                    audioChunks.push(
                        event.data
                    );

                }

            }
        );


        mediaRecorder.addEventListener(
            "stop",
            async ()=>{

                const type =
                    mediaRecorder.mimeType ||
                    mimeType ||
                    "audio/webm";

                const blob =
                    new Blob(
                        audioChunks,
                        {
                            type
                        }
                    );

                cleanupVoiceStream();

                if(blob.size){

                    await sendVoiceBlob(
                        blob,
                        type
                    );

                }

            }
        );


        mediaRecorder.start(250);

    }catch(error){

        cleanupVoiceRecordingState();

        alert(
            error.message ||
            "Could not start voice recording."
        );

    }

}


function stopVoiceRecording(){

    if(!mediaRecorder){

        cleanupVoiceRecordingState();

        return;

    }

    try{

        if(
            mediaRecorder.state !==
            "inactive"
        ){

            mediaRecorder.stop();

        }

    }catch{}

    recordingVoice = false;

}


function cleanupVoiceStream(){

    if(mediaStream){

        mediaStream
            .getTracks()
            .forEach(track=>{

                try{
                    track.stop();
                }catch{}

            });

    }

    mediaStream = null;

}


function cleanupVoiceRecordingState(){

    cleanupVoiceStream();

    mediaRecorder = null;

    audioChunks = [];

    recordingVoice = false;

    const button =
        $("novaVoiceBtn");

    if(button){

        button.textContent =
            "ÃƒÂ°Ã…Â¸Ã…Â½Ã‚Â¤";

        button.classList.remove(
            "recording"
        );

    }

}


async function sendVoiceBlob(blob, mimeType){

    if(!selected || selected.id === "nova-ai"){
        return;
    }

    try{

        const reader = new FileReader();

        const result = await new Promise((resolve, reject) => {
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error("Could not read voice audio"));
            reader.readAsDataURL(blob);
        });

        const base64 = String(result).split(",")[1];

        if(!base64){
            throw new Error("Voice audio is empty");
        }

        const contentType =
            (blob.type || mimeType || "audio/webm").split(";")[0];

        const audioData =
            `data:${contentType};base64,${base64}`;

        const data = await api("/api/voice", {
            method: "POST",
            body: JSON.stringify({
                receiverId: selected.id,
                audio: audioData
            })
        });

        if(data.message){
            addMessage(data.message);
        }

    }catch(error){

        alert(error.message);

    }finally{

        mediaRecorder = null;
        audioChunks = [];

        const button = $("novaVoiceBtn");

        if(button){
            button.disabled = false;
            button.textContent = "🎙️";
            button.classList.remove("recording");
        }

    }
}

// ============================================================
// CONTACTS
// ============================================================

function setupContactsButton(){

    const sidebar =
        $("users")?.parentElement;

    if(!sidebar) return;

    if($("novaContactsBtn")){
        return;
    }

    const button =
        document.createElement("button");

    button.id =
        "novaContactsBtn";

    button.type =
        "button";

    button.className =
        "nova-contacts-btn";

    button.textContent =
        "ÃƒÂ°Ã…Â¸Ã¢â‚¬ËœÃ‚Â¥ Contacts";

    button.addEventListener(
        "click",
        importContacts
    );

    sidebar.insertBefore(
        button,
        $("users")
    );

}


async function importContacts(){

    if(
        "contacts" in navigator &&
        "ContactsManager" in window
    ){

        try{

            const selectedContacts =
                await navigator.contacts.select(
                    ["name","tel"],
                    {
                        multiple:true
                    }
                );

            const list = [];

            selectedContacts.forEach(
                contact=>{

                    const name =
                        contact.name?.[0] || "";

                    const phones =
                        contact.tel || [];

                    phones.forEach(
                        phone=>{

                            list.push({
                                name,
                                phone
                            });

                        }
                    );

                }
            );

            await matchContacts(list);

        }catch(error){

            console.error(
                error
            );

        }

    }else{

        alert(
            "Contact access is not available in this browser."
        );

    }

}


async function matchContacts(list){

    try{

        const data =
            await api(
                "/api/contacts/match",
                {
                    method:"POST",
                    body:JSON.stringify({
                        contacts:list
                    })
                }
            );

        contacts =
            data.contacts || [];

        renderUsers();

        alert(
            contacts.length
                ? `${contacts.length} contacts are using Nova.`
                : "None of your contacts are using Nova yet."
        );

    }catch(error){

        alert(
            error.message
        );

    }

}


// ============================================================
// NOVA JUMP GAME
// ============================================================

function setupNovaJump(){

    addNovaJumpButton();

    if($("novaJumpStyles")){
        return;
    }

    const style =
        document.createElement("style");

    style.id =
        "novaJumpStyles";

    style.textContent = `

        #novaJumpOverlay{
            position:fixed;
            inset:0;
            z-index:999999;
            display:none;
            background:#050816;
        }

        #novaJumpContainer{
            width:100%;
            height:100%;
            display:flex;
            flex-direction:column;
            background:#050816;
        }

        #novaJumpHeader{
            height:58px;
            min-height:58px;
            display:flex;
            align-items:center;
            gap:12px;
            padding:8px 14px;
            background:#0b1028;
            border-bottom:1px solid #ffffff18;
        }

        #novaJumpBack{
            width:42px;
            height:42px;
            border:0;
            border-radius:12px;
            background:#ffffff12;
            color:white;
            font-size:24px;
            cursor:pointer;
        }

        #novaJumpTitle{
            color:white;
            font-size:18px;
            font-weight:800;
        }

        #novaJumpFrame{
            width:100%;
            height:calc(100% - 58px);
            border:0;
            display:block;
            background:#050816;
        }

        #novaJumpButton{
            width:100%;
            margin:10px 0;
            padding:14px 16px;
            border:0;
            border-radius:15px;
            background:linear-gradient(
                135deg,
                #586cff,
                #9d4cff
            );
            color:white;
            font-size:16px;
            font-weight:800;
            cursor:pointer;
            display:flex;
            align-items:center;
            justify-content:center;
            gap:8px;
            box-shadow:0 8px 25px #586cff33;
        }

    `;

    document.head.appendChild(
        style
    );

}


function addNovaJumpButton(){

    if($("novaJumpButton")){
        return;
    }

    const button =
        document.createElement("button");

    button.id =
        "novaJumpButton";

    button.type =
        "button";

    button.innerHTML = `
        ÃƒÂ°Ã…Â¸Ã…Â½Ã‚Â®
        <span>
            Nova Jump Game
        </span>
    `;

    button.addEventListener(
        "click",
        openNovaJump
    );

    const usersElement =
        $("users");

    if(
        usersElement &&
        usersElement.parentElement
    ){

        usersElement.parentElement.insertBefore(
            button,
            usersElement
        );

    }

}


function openNovaJump(){

    setupNovaJump();

    if(!novaJumpOverlay){

        novaJumpOverlay =
            document.createElement("div");

        novaJumpOverlay.id =
            "novaJumpOverlay";

        novaJumpOverlay.innerHTML = `

            <div id="novaJumpContainer">

                <div id="novaJumpHeader">

                    <button
                        id="novaJumpBack"
                        type="button"
                    >
                        ÃƒÂ¢Ã¢â‚¬Â Ã‚Â
                    </button>

                    <div id="novaJumpTitle">
                        ÃƒÂ°Ã…Â¸Ã…Â½Ã‚Â® Nova Jump Game
                    </div>

                </div>

                <iframe
                    id="novaJumpFrame"
                    src="./game/index.html"
                    title="Nova Jump Game"
                    allow="fullscreen; gamepad; autoplay"
                    allowfullscreen
                ></iframe>

            </div>

        `;

        document.body.appendChild(
            novaJumpOverlay
        );


        $("novaJumpBack")
            .addEventListener(
                "click",
                closeNovaJump
            );


        const frame =
            $("novaJumpFrame");

        frame.addEventListener(
            "error",
            ()=>{

                console.error(
                    "Nova Jump failed to load."
                );

            }
        );

    }


    const frame =
        $("novaJumpFrame");

    /*
       Force reload every time the game opens.
    */

    frame.src =
        "./game/index.html";


    novaJumpOverlay.style.display =
        "block";

    document.body.style.overflow =
        "hidden";

}


function closeNovaJump(){

    if(!novaJumpOverlay){
        return;
    }

    novaJumpOverlay.style.display =
        "none";

    document.body.style.overflow =
        "";

}


document.addEventListener(
    "keydown",
    event=>{

        if(
            event.key === "Escape" &&
            novaJumpOverlay &&
            novaJumpOverlay.style.display !== "none"
        ){

            closeNovaJump();

        }

    }
);


// ============================================================
// ALL EVENTS
// ============================================================

function setupAllEvents(){

    setupSearch();

    setupComposer();

    setupTyping();

    $("logout")
        ?.addEventListener(
            "click",
            logoutNova
        );

    setupNovaJump();

}


// ============================================================
// START
// ============================================================

document.addEventListener(
    "DOMContentLoaded",
    ()=>{

        console.log(
            "Nova Messenger started"
        );

        console.log(
            "Nova Jump Game: ON"
        );

        console.log(
            "Nova Jump: 1000 Levels"
        );

        console.log(
            "Nova Jump: Endless Mode"
        );

        setupAllEvents();

        boot();

    }
);
