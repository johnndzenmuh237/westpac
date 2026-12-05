/* user-swap-any.js: any-to-any swap modal (crypto <-> USD <-> any fiat), replacing the old
   crypto-only swap modal, with a lock notice when admin has locked swaps. */
(function(){
  function fmt2(n){ return (Number(n)||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }

  window.openSwapModal = async function(fromKind, fromCode, fromNetwork){
    var st = { locked:false, note:'' };
    try { st = await api('/user/swap-lock'); } catch(e) {}
    if (st.locked) {
      openModal('<h3><i class="fa-solid fa-lock"></i> Swaps Locked</h3>' +
        '<div class="warn-box"><i class="fa-solid fa-triangle-exclamation"></i> Your swaps have been locked by the administrator.' +
        (st.note ? '<div style="margin-top:8px;"><b>Note:</b> ' + esc(st.note) + '</div>' : '') + '</div>' +
        '<p class="muted" style="font-size:13px;margin-top:12px;">Please contact support if you have questions.</p>' +
        '<button class="btn btn-outline btn-block" onclick="closeModal()">Close</button>');
      return;
    }

    REF = await api('/user/reference');
    var u = await api('/user/me');
    var fiatBalances = []; try { fiatBalances = await api('/user/fiat-balances'); } catch(e) {}
    var fx = { rates:{USD:1}, date:'unavailable' }; try { fx = await api('/user/fx-rates'); } catch(e) {}

    var fromBalance = 0, fromLabel = '';
    if (fromKind === 'crypto') {
      var h = u.holdings[fromCode + '_' + fromNetwork];
      fromBalance = h ? Number(h.balance)||0 : 0;
      fromLabel = fromCode + ' (' + fromNetwork + ')';
    } else if (fromCode === 'USD') {
      fromBalance = Number(u.usdBalance)||0; fromLabel = 'USD';
    } else {
      var fb = fiatBalances.find(function(x){ return x.currency===fromCode; });
      fromBalance = fb ? Number(fb.balance)||0 : 0; fromLabel = fromCode;
    }

    var destOptions = ['<option value="fiat|USD">USD — cash balance</option>'];
    (u.preferredCurrencies||[]).forEach(function(c){
      if (!/^[A-Z]{3}$/.test(c) || c==='USD' || (REF.coins && REF.coins[c])) return;
      if (fromKind!=='fiat' || fromCode!==c) destOptions.push('<option value="fiat|' + c + '">' + c + ' — fiat balance</option>');
    });
    Object.keys(REF.coins).forEach(function(c){
      REF.coins[c].networks.forEach(function(n){
        if (fromKind==='crypto' && fromCode===c && fromNetwork===n) return;
        destOptions.push('<option value="crypto|' + c + '|' + n + '">' + c + ' — ' + REF.coins[c].name + ' · ' + n + '</option>');
      });
    });
    if (fromKind==='fiat' && fromCode==='USD') destOptions.shift(); // USD can't swap to USD

    openModal('<h3>Swap ' + esc(fromLabel) + '</h3>' +
      '<p class="muted" style="font-size:13px;">Available: ' + (fromKind==='crypto'?fmtCoin(fromBalance):fmt2(fromBalance)) + ' ' + esc(fromLabel) + '</p>' +
      '<div class="field"><label>Swap to</label><select id="swapToSel" onchange="updateSwapAnyEstimate()">' + destOptions.join('') + '</select></div>' +
      '<div class="field"><label>Amount (' + esc(fromCode) + ')</label><input type="number" id="swapAnyAmount" step="any" min="0" max="' + fromBalance + '" placeholder="0.00" oninput="updateSwapAnyEstimate()"></div>' +
      '<div id="swapAnyEstimate" class="creds-box" style="margin-top:0;padding:12px;font-size:13px;">Enter an amount to see what you will receive.</div>' +
      '<div class="hint" id="swapAnyFxNote" style="margin-top:8px;"></div>' +
      '<div class="row gap-8" style="margin-top:14px;">' +
      '<button class="btn btn-outline btn-sm" onclick="document.getElementById(\'swapAnyAmount\').value=\'' + fromBalance + '\';updateSwapAnyEstimate()">Max</button>' +
      '<button class="btn btn-primary btn-block" onclick="doSwapAny(\'' + fromKind + '\',\'' + fromCode + '\',\'' + (fromNetwork||'') + '\')">Confirm Swap</button></div>');

    window._swapAnyCtx = { fromKind:fromKind, fromCode:fromCode, fromNetwork:fromNetwork, fromRate: fromKind==='crypto' ? (REF.coins[fromCode]?.price||0) : (fromCode==='USD'?1:(fx.rates[fromCode]?1/fx.rates[fromCode]:null)), fx:fx, ref:REF };
    document.getElementById('swapAnyFxNote').textContent = fx.date && fx.date!=='unavailable' ? ('FX date ' + fx.date) : 'Live FX rate unavailable for some currencies — those options may fail at confirm time.';
  };

  window.updateSwapAnyEstimate = function(){
    var box = document.getElementById('swapAnyEstimate');
    var amount = parseFloat(document.getElementById('swapAnyAmount').value);
    var sel = document.getElementById('swapToSel').value.split('|');
    var ctx = window._swapAnyCtx;
    if (!amount || amount<=0 || !ctx.fromRate){ box.textContent = "Enter an amount to see what you'll receive."; return; }
    var usdValue = amount * ctx.fromRate;
    var toRate;
    if (sel[0]==='fiat') toRate = sel[1]==='USD' ? 1 : (ctx.fx.rates[sel[1]] ? 1/ctx.fx.rates[sel[1]] : null);
    else toRate = ctx.ref.coins[sel[1]]?.price || null;
    if (!toRate){ box.innerHTML = '<span style="color:var(--red);">Live rate unavailable for this destination right now.</span>'; return; }
    var received = usdValue / toRate;
    var label = sel[0]==='fiat' ? sel[1] : (sel[1] + ' (' + sel[2] + ')');
    box.innerHTML = "You'll receive about <b style=\"color:var(--cyan);\">" + (sel[0]==='fiat'?received.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):fmtCoin(received)) + ' ' + esc(label) + '</b> at the current rate.';
  };

  window.doSwapAny = async function(fromKind, fromCode, fromNetwork){
    var amount = parseFloat(document.getElementById('swapAnyAmount').value);
    if (!amount || amount<=0){ toast('Enter a valid amount','err'); return; }
    var sel = document.getElementById('swapToSel').value.split('|');
    var from = fromKind==='crypto' ? {kind:'crypto', code:fromCode, network:fromNetwork} : {kind:'fiat', code:fromCode};
    var to = sel[0]==='crypto' ? {kind:'crypto', code:sel[1], network:sel[2]} : {kind:'fiat', code:sel[1]};
    try{
      var r = await api('/user/swap-any', { method:'POST', body:{ from:from, to:to, amount:amount } });
      closeModal();
      toast('Swap completed','ok');
      if (typeof renderWallet === 'function') await renderWallet();
      if (typeof window.renderDashboard === 'function') await window.renderDashboard();
      if (typeof refreshNotifBadge === 'function') await refreshNotifBadge();
    }catch(e){
      if (e && e.data && e.data.swapLocked) { closeModal(); toast(e.message,'err'); return; }
      toast(e.message,'err');
    }
  };
})();
