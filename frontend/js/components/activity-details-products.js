/**
 * ADCO Field Operations - Activity Details Products Modal
 */
(function (global) {
  'use strict';
  function createProductsController(ctx) {
    const { Catalogs, BrandShareUtil, showToast, getActiveProducts, setActiveProducts, refreshIcons } = ctx;
    let modalMode = 'add';
    let replaceTargetIdx = null;
    let openModalFn = null;

    function recalcBrandShareSilently(productsList) {
      try {
        const distinctBrands = [...new Set((productsList || []).map((p) => p.brand).filter(Boolean))];
        const count = distinctBrands.length;
        const share = count > 0 ? Number((1 / count).toFixed(4)) : 1;
        if (BrandShareUtil && typeof BrandShareUtil.computeShare === 'function') {
          ctx.latestBrandShare = BrandShareUtil.computeShare(distinctBrands);
        } else {
          ctx.latestBrandShare = share;
        }
        const badge = document.getElementById('ad-edit-brand-share-badge');
        if (badge) badge.style.display = 'none';
      } catch (_) {}
    }

    function renderSelectedProductsList() {
      const mount = document.getElementById('ad-edit-selected-products-mount');
      if (!mount) return;

      const list = getActiveProducts();
      recalcBrandShareSilently(list);
      if (list.length === 0) {
        mount.innerHTML = '<span style="font-size: 0.84rem; color: #94a3b8;">لم يتم اختيار أصناف بعد. اضغط "إضافة منتج جديد" أعلاه.</span>';
        return;
      }

      mount.innerHTML = list
        .map((p, idx) => {
          const skuName = p.skuItem || p.sku || '';
          const tagHtml = p._changeTag === 'added'
            ? '<span class="ad-prod-status-tag tag-added">جديد</span>'
            : p._changeTag === 'replaced'
            ? '<span class="ad-prod-status-tag tag-replaced">تم التعديل</span>'
            : '';
          return `
            <div class="ad-prod-edit-card ${p._changeTag ? 'is-modified' : ''}" data-idx="${idx}">
              <div class="ad-prod-edit-info">
                <div class="ad-prod-edit-badges">
                  <span class="ad-prod-brand-pill">${p.brand}</span>
                  ${tagHtml}
                </div>
                <div class="ad-prod-edit-sku">${skuName}</div>
              </div>
              <div class="ad-prod-edit-actions">
                <button type="button" class="btn btn-outline btn-sm btn-replace-sku" data-idx="${idx}" title="تبديل أو تغيير هذا المنتج">
                  <i data-lucide="refresh-cw" class="ui-icon ui-icon-sm"></i>
                  <span>تبديل / تغيير</span>
                </button>
                <button type="button" class="btn btn-danger-subtle btn-sm btn-remove-sku" data-idx="${idx}" title="حذف هذا المنتج">
                  <i data-lucide="trash-2" class="ui-icon ui-icon-sm"></i>
                  <span>حذف</span>
                </button>
              </div>
            </div>
          `;
        })
        .join('');

      mount.querySelectorAll('.btn-replace-sku').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.idx);
          const item = getActiveProducts()[idx];
          if (typeof openModalFn === 'function') openModalFn('replace', idx, item);
        });
      });

      mount.querySelectorAll('.btn-remove-sku').forEach((btn) => {
        btn.addEventListener('click', () => {
          const listNow = getActiveProducts();
          if (listNow.length <= 1) {
            showToast('يجب الإبقاء على منتج واحد على الأقل، أو استخدم زر "تبديل / تغيير"', 'warning');
            return;
          }
          const idx = Number(btn.dataset.idx);
          const updated = [...listNow];
          updated.splice(idx, 1);
          setActiveProducts(updated);
          renderSelectedProductsList();
          showToast('تم حذف المنتج من القائمة', 'info');
        });
      });

      const refreshFn = refreshIcons || global.refreshIcons;
      if (typeof refreshFn === 'function') refreshFn(mount);
    }

    function setupProductModal() {
      const modal = document.getElementById('ad-product-picker-modal');
      const openBtn = document.getElementById('ad-open-product-modal-btn');
      const closeBtn = document.getElementById('ad-close-product-modal-btn');
      const cancelBtn = document.getElementById('ad-cancel-sku-btn');
      const confirmBtn = document.getElementById('ad-confirm-sku-btn');
      const titleEl = document.getElementById('ad-picker-modal-title');

      const brandSel = document.getElementById('ad-picker-brand');
      const mainSel = document.getElementById('ad-picker-main');
      const subSel = document.getElementById('ad-picker-sub');
      const skuSel = document.getElementById('ad-picker-sku');

      const defaultHierarchy = {
        'فلفيتا': {
          'معطرات الأقمشة': {
            'معطر مركز': [
              'فلفيتا معطر أقمشة مركز نسيم الزهور 1 لتر',
              'فلفيتا معطر أقمشة مركز لافندر 1 لتر',
              'فلفيتا معطر أقمشة مركز عبير الشرق 1 لتر'
            ],
            'معطر عادي': [
              'فلفيتا معطر أقمشة عادي نسيم الربيع 2 لتر',
              'فلفيتا معطر أقمشة عادي ندى الصباح 2 لتر'
            ]
          }
        },
        'فييا': {
          'سائل غسيل الأطباق': {
            'فييا مركز بالليمون': [
              'فييا سائل غسيل أطباق بالليمون الأخضر 1 لتر',
              'فييا سائل غسيل أطباق بالتفاح 1 لتر'
            ]
          }
        },
        'ديفا': {
          'العناية الشخصية والجمال': {
            'شاور جل وصابون سائل': [
              'ديفا صابون سائل لليدين بالعود 500 مل',
              'ديفا صابون سائل لليدين بالورد 500 مل'
            ]
          }
        },
        'كلوريل': {
          'مبيضات ومطهرات': {
            'كلور عادي': [
              'كلوريل مبيض ملابس ومطهر عام 1 لتر',
              'كلوريل مبيض ملابس برائحة الليمون 1 لتر'
            ]
          }
        }
      };
      const catalogHierarchy = (Catalogs && Catalogs.productHierarchy) || defaultHierarchy;

      function populateSelect(el, items) {
        if (!el) return;
        el.innerHTML = items.map((it) => `<option value="${it}">${it}</option>`).join('');
      }

      function syncCascade(brand, main, sub, sku) {
        const brands = Object.keys(catalogHierarchy);
        if (!brandSel.options.length) populateSelect(brandSel, brands);
        const selB = (brand && brands.includes(brand)) ? brand : (brandSel.value || brands[0]);
        brandSel.value = selB;

        const mains = Object.keys(catalogHierarchy[selB] || {});
        populateSelect(mainSel, mains);
        const selM = (main && mains.includes(main)) ? main : (mains[0] || '');
        mainSel.value = selM;

        const subs = Object.keys((catalogHierarchy[selB] && catalogHierarchy[selB][selM]) || {});
        populateSelect(subSel, subs);
        const selS = (sub && subs.includes(sub)) ? sub : (subs[0] || '');
        subSel.value = selS;

        const skus = (catalogHierarchy[selB] && catalogHierarchy[selB][selM] && catalogHierarchy[selB][selM][selS]) || [];
        populateSelect(skuSel, skus);
        if (sku && skus.includes(sku)) skuSel.value = sku;
      }

      openModalFn = (mode, targetIdx, existingItem) => {
        modalMode = mode === 'replace' ? 'replace' : 'add';
        replaceTargetIdx = modalMode === 'replace' ? targetIdx : null;
        if (titleEl) {
          titleEl.textContent = modalMode === 'replace'
            ? 'تبديل المنتج الحالي بمنتج آخر'
            : 'إضافة منتج جديد مع المنتجات الحالية';
        }
        if (confirmBtn) {
          confirmBtn.textContent = modalMode === 'replace' ? 'حفظ التبديل' : 'إضافة الصنف';
        }
        if (modalMode === 'replace' && existingItem) {
          syncCascade(existingItem.brand, existingItem.mainGroup, existingItem.subGroup, existingItem.skuItem || existingItem.sku);
        } else {
          syncCascade('فلفيتا');
        }
        if (modal) modal.classList.add('active');
      };

      if (brandSel) brandSel.addEventListener('change', () => syncCascade(brandSel.value));
      if (mainSel) mainSel.addEventListener('change', () => syncCascade(brandSel.value, mainSel.value));
      if (subSel) subSel.addEventListener('change', () => syncCascade(brandSel.value, mainSel.value, subSel.value));

      if (openBtn) openBtn.addEventListener('click', () => openModalFn('add', null, null));

      const closeModal = () => modal && modal.classList.remove('active');
      if (closeBtn) closeBtn.addEventListener('click', closeModal);
      if (cancelBtn) cancelBtn.addEventListener('click', closeModal);

      if (confirmBtn) {
        confirmBtn.addEventListener('click', () => {
          const brand = brandSel.value;
          const mainGroup = mainSel.value;
          const subGroup = subSel.value;
          const skuItem = skuSel.value;
          if (!brand || !skuItem) {
            showToast('يرجى اختيار الصنف المطلوب', 'warning');
            return;
          }

          const current = [...getActiveProducts()];
          if (modalMode === 'replace' && replaceTargetIdx !== null && current[replaceTargetIdx]) {
            current[replaceTargetIdx] = { brand, mainGroup, subGroup, skuItem, sku: skuItem, _changeTag: 'replaced' };
            setActiveProducts(current);
            renderSelectedProductsList();
            closeModal();
            showToast(`تم استبدال المنتج بـ ${skuItem}`, 'success');
            return;
          }

          if (current.some((item) => (item.skuItem || item.sku) === skuItem)) {
            showToast('هذا الصنف مضاف بالفعل في القائمة', 'warning');
            return;
          }
          current.push({ brand, mainGroup, subGroup, skuItem, sku: skuItem, _changeTag: 'added' });
          setActiveProducts(current);
          renderSelectedProductsList();
          closeModal();
          showToast(`تمت إضافة ${skuItem} بنجاح`, 'success');
        });
      }
    }

    return { renderSelectedProductsList, setupProductModal };
  }
  global.ActivityDetailsProducts = { create: createProductsController };
})(typeof window !== 'undefined' ? window : globalThis);
