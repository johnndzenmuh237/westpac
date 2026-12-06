/* admin-withdrawal-lock.js: adds Lock/Unlock withdrawal control to the Manage User modal.
   While locked, admin can edit the note in place without unlocking. */
(function(){
  async function renderLockBox(userId){
    var box = document.getElementById('wlBox');
    if (!box) return;
    box.innerHTML = '<div class="muted" style="font-size:12.5px;">Loading...</div>';
    var st = { locked:false, note:'' };
    try { st = await api('/admin/users/' + userId + '/withdrawal-lock'); } catch(e) {}
    if (st.locked) {
      box.innerHTML =
        '<div class="warn-box" style="margin-bottom:10px;"><i class="fa-solid fa-lock"></i> Withdrawals are LOCKED for this user.</div>' +
        '<div class="field"><label>Note shown to user</label><textarea id="wlNote">' + esc(st.note) + '</textarea></div>' +
        '<div class="row gap-8">' +
        '<button class="btn btn-outline btn-sm" onclick="wlUpdateNote(\'' + userId + '\')"><i class="fa-solid fa-pen"></i> Update Note</button>' +
        '<button class="btn btn-outline btn-sm" onclick="wlUnlock(\'' + userId + '\')"><i class="fa-solid fa-lock-open"></i> Unlock Withdrawals</button>' +
        '</div>';
    } else {
      box.innerHTML =
        '<div class="field"><label>Lock note (shown to user)</label><textarea id="wlNote" rows="2" placeholder="e.g. Please contact support to verify your account before withdrawing."></textarea></div>' +
        '<button class="btn btn-danger btn-sm" onclick="wlLock(\'' + userId + '\')"><i class="fa-solid fa-lock"></i> Lock Withdrawals</button>';
    }
  }
  window.wlLock = async function(userId){
    var note = (document.getElementById('wlNote') || {}).value || '';
    try { await api('/admin/users/' + userId + '/withdrawal-lock', { method:'POST', body:{ note:note } }); toast('Withdrawals locked','ok'); renderLockBox(userId); }
    catch(e){ toast(e.message,'err'); }
  };
  window.wlUpdateNote = async function(userId){
    var note = (document.getElementById('wlNote') || {}).value || '';
    try { await api('/admin/users/' + userId + '/withdrawal-lock', { method:'POST', body:{ note:note } }); toast('Note updated','ok'); renderLockBox(userId); }
    catch(e){ toast(e.message,'err'); }
  };
  window.wlUnlock = async function(userId){
    try { await api('/admin/users/' + userId + '/withdrawal-unlock', { method:'POST' }); toast('Withdrawals unlocked','ok'); renderLockBox(userId); }
    catch(e){ toast(e.message,'err'); }
  };

  var baseOpenManageUser = window.openManageUser;
  window.openManageUser = async function(userId){
    await baseOpenManageUser.apply(this, arguments);
    var modal = document.querySelector('.modal');
    if (!modal || modal.querySelector('#wlBox')) return;
    var anchor = modal.querySelector('.btn-outline-block, button[onclick="closeModal()"]');
    var section = document.createElement('div');
    section.className = 'card';
    section.style.cssText = 'padding:16px;margin-bottom:14px;background:var(--bg-soft);';
    section.innerHTML = '<div class="card-title" style="font-size:13.5px;margin-bottom:10px;"><i class="fa-solid fa-ban"></i> Withdrawal Access</div><div id="wlBox"></div>';
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(section, anchor);
    else modal.appendChild(section);
    renderLockBox(userId);
  };
})();
