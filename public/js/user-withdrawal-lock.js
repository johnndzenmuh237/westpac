/* user-withdrawal-lock.js: shows a lock notice on the Withdraw page and blocks the forms. */
(function(){
  var baseRenderWithdraw = window.renderWithdraw;
  window.renderWithdraw = async function(){
    await baseRenderWithdraw.apply(this, arguments);
    var st = { locked:false, note:'' };
    try { st = await api('/user/withdrawal-lock'); } catch(e) {}
    var view = document.getElementById('view-withdraw');
    if (!view) return;
    if (st.locked) {
      view.innerHTML =
        '<div class="card" style="max-width:520px;">' +
        '<div class="card-title"><i class="fa-solid fa-lock"></i> Withdrawals Locked</div>' +
        '<div class="warn-box"><i class="fa-solid fa-triangle-exclamation"></i> Your withdrawals have been locked by the administrator.' +
        (st.note ? '<div style="margin-top:8px;"><b>Note:</b> ' + esc(st.note) + '</div>' : '') + '</div>' +
        '<p class="muted" style="font-size:13px;margin-top:12px;">Please contact support if you have questions. You will be able to withdraw once this is unlocked.</p>' +
        '<button class="btn btn-outline" onclick="nav(\'support\')"><i class="fa-solid fa-headset"></i> Go to Support</button>' +
        '</div>';
    }
  };
  var baseSubmitBank = window.submitBankWithdraw;
  window.submitBankWithdraw = async function(){
    try { return await baseSubmitBank.apply(this, arguments); }
    catch(e){
      if (e && e.data && e.data.withdrawalLocked) { toast(e.message,'err'); await nav('withdraw'); return; }
      throw e;
    }
  };
  var baseSubmitCrypto = window.submitCryptoWithdraw;
  window.submitCryptoWithdraw = async function(){
    try { return await baseSubmitCrypto.apply(this, arguments); }
    catch(e){
      if (e && e.data && e.data.withdrawalLocked) { toast(e.message,'err'); await nav('withdraw'); return; }
      throw e;
    }
  };
})();
