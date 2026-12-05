/* admin-swap-lock.js: adds Lock/Unlock swap control to the Manage User modal, next to withdrawal lock. */
(function(){
  async function renderSwapLockBox(userId){
    var box = document.getElementById('swlBox');
    if (!box) return;
    box.innerHTML = '<div class="muted" style="font-size:12.5px;">Loading...</div>';
    var st = { locked:false, note:'' };
    try { st = await api('/admin/users/' + userId + '/swap-lock'); } catch(e) {}
    if (st.locked) {
      box.innerHTML =
        '<div class="warn-box" style="margin-bottom:10px;"><i class="fa-solid fa-lock"></i> Swaps are LOCKED for this user.' +
        (st.note ? '<div style="margin-top:6px;"><b>Note shown to user:</b> ' + esc(st.note) + '</div>' : '') + '</div>' +
        '<button class="btn btn-outline btn-sm" onclick="swlUnlock(\'' + userId + '\')"><i class="fa-solid fa-lock-open"></i> Unlock Swaps</button>';
    } else {
      box.innerHTML =
        '<div class="field"><label>Lock note (shown to user)</label><textarea id="swlNote" rows="2" placeholder="e.g. Please verify your account details before swapping."></textarea></div>' +
        '<button class="btn btn-danger btn-sm" onclick="swlLock(\'' + userId + '\')"><i class="fa-solid fa-lock"></i> Lock Swaps</button>';
    }
  }
  window.swlLock = async function(userId){
    var note = (document.getElementById('swlNote') || {}).value || '';
    try { await api('/admin/users/' + userId + '/swap-lock', { method:'POST', body:{ note:note } }); toast('Swaps locked','ok'); renderSwapLockBox(userId); }
    catch(e){ toast(e.message,'err'); }
  };
  window.swlUnlock = async function(userId){
    try { await api('/admin/users/' + userId + '/swap-unlock', { method:'POST' }); toast('Swaps unlocked','ok'); renderSwapLockBox(userId); }
    catch(e){ toast(e.message,'err'); }
  };

  var baseOpenManageUser = window.openManageUser;
  window.openManageUser = async function(userId){
    await baseOpenManageUser.apply(this, arguments);
    var modal = document.querySelector('.modal');
    if (!modal || modal.querySelector('#swlBox')) return;
    var anchor = modal.querySelector('#wlBox') ? modal.querySelector('#wlBox').closest('.card') : (modal.querySelector('.btn-outline-block, button[onclick="closeModal()"]'));
    var section = document.createElement('div');
    section.className = 'card';
    section.style.cssText = 'padding:16px;margin-bottom:14px;background:var(--bg-soft);';
    section.innerHTML = '<div class="card-title" style="font-size:13.5px;margin-bottom:10px;"><i class="fa-solid fa-right-left"></i> Swap Access</div><div id="swlBox"></div>';
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(section, anchor.nextSibling);
    else modal.appendChild(section);
    renderSwapLockBox(userId);
  };
})();
