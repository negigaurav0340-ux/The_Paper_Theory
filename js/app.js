(async () => {
  'use strict';
  await Promise.all([window.TPT_CATALOGUE_READY,window.TPT_PRODUCTS_READY,window.TPT_SETTINGS_READY,window.TPT_PACKS_READY]);
  const catalogue = window.CATALOGUE;
  const products = catalogue.products;
  for (const product of products) {
    if (!product.id?.startsWith('PACK-')) continue;
    const designs = (window.STICKER_CATALOGUE || []).filter(item => item.pack_id === product.id).map(item => item.image);
    product.images = [...new Set([product.images?.[0], ...designs, 'assets/stickers/quality-card.svg'].filter(Boolean))];
  }
  const byId = id => products.find(product => product.id === id);
  const money = value => value == null ? 'Quote after review' : `₹${Number(value).toLocaleString('en-IN')}`;
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const priceMarkup = price => money(price);
  const magnetDesign = card => { const select = card.querySelector('[data-magnet-design]'); return select ? select.options[select.selectedIndex]?.textContent || '' : ''; };
  const safeParse = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  let cart = window.TPTCartUtils.normalize(safeParse('tpt-cart-v4', []),products);
  const savedFavourites=safeParse('tpt-favourites-v4',[]);let favourites = new Set(Array.isArray(savedFavourites)?savedFavourites:[]);
  let state = { category: 'All', query: '', fandom: '', sort: 'featured', savedOnly: false };
  let currentProduct = null;
  let selectedUpload = null;
  const $ = selector => document.querySelector(selector);
  const grid = $('#productGrid');
  const categoryHost = $('#categories');
  const dialog = $('#productDialog');
  const cartDialog = $('#cartDialog');

  function saveState() {
    orderPdfLink='';orderPdfSignature='';
    localStorage.setItem('tpt-cart-v4', JSON.stringify(cart));
    localStorage.setItem('tpt-favourites-v4', JSON.stringify([...favourites]));
  }
  function toast(message) {
    const node = $('#toast'); node.textContent = message; node.classList.add('show');
    clearTimeout(toast.timer); toast.timer = setTimeout(() => node.classList.remove('show'), 4500);
  }
  const quantityMarkup = () => '<div class="purchase-quantity" hidden aria-label="Quantity in bag"><button type="button" data-purchase-step="-1" aria-label="Decrease quantity">−</button><output aria-live="polite">0</output><button type="button" data-purchase-step="1" aria-label="Increase quantity">+</button></div>';
  const haptic = () => { try { navigator.vibrate?.(18); } catch {} };
  function syncPurchaseCounters() {
    document.querySelectorAll('.purchase-quantity').forEach(node=>{
      const host=node.closest('.card')||node.closest('#productDialog')||node.closest('.lightbox-copy');
      const productId=host?.dataset.id||host?.dataset.productId;
      const variantId=host?.dataset.variantId;
      const items=cart.filter(i=>i.type==='product'&&i.productId===productId&&(!variantId||i.variantId===variantId));
      const total=items.reduce((n,i)=>n+i.quantity,0);node.hidden=total===0;
      const output=node.querySelector('output');output.value=String(total);output.textContent=String(total);
      node.dataset.cartKey=items.at(-1)?.key||'';
    });
  }
  document.addEventListener('click', event => {
    const button=event.target.closest('[data-purchase-step]');if(!button)return;
    const node=button.closest('.purchase-quantity'),item=cart.find(i=>i.key===node.dataset.cartKey);if(!item)return;
    item.quantity=Math.max(0,Math.min(99,item.quantity+Number(button.dataset.purchaseStep)));
    if(!item.quantity){cart=cart.filter(i=>i!==item);toast('Removed from your bag');}
    saveState();updateCartCount();syncPurchaseCounters();haptic();
  });
  const purchaseQuantity = () => 1;
  const photoFields = () => '<div class="photo-fields"><h4>Your Polaroid photos</h4><label>Google Drive folder link<input data-photo-drive type="url" placeholder="https://drive.google.com/…"></label><label>Select photos<input data-photo-files type="file" accept="image/jpeg,image/png,image/webp" multiple></label><div class="photo-previews"></div><p class="photo-note" role="status">Select photos for a local preview, or add a shareable Drive link. Send original files on WhatsApp to complete your order; this form does not upload them.</p></div>';
  document.addEventListener('change',event=>{
    const input=event.target.closest('[data-photo-files]');if(!input)return;
    const host=input.closest('.photo-fields'),preview=host.querySelector('.photo-previews');
    preview.querySelectorAll('img').forEach(img=>URL.revokeObjectURL(img.src));preview.replaceChildren();
    const files=[...input.files];const valid=files.length<=12&&files.every(f=>['image/jpeg','image/png','image/webp'].includes(f.type)&&f.size<=10*1024*1024);
    if(!valid){input.value='';host.querySelector('.photo-note').textContent='Choose up to 12 JPG, PNG or WebP photos, each under 10 MB.';return;}
    files.forEach(file=>{const img=document.createElement('img');img.src=URL.createObjectURL(file);img.alt=file.name;preview.append(img);});
    host.querySelector('.photo-note').textContent=files.length+' photos selected locally. Send the original files on WhatsApp; nothing is uploaded automatically.';
  });
  function photoSelection(host,product,variant){
    if(product.id!=='POL-001')return '';
    const drive=host.querySelector('[data-photo-drive]')?.value.trim(),files=[...(host.querySelector('[data-photo-files]')?.files||[])];
    if(drive){try{const url=new URL(drive);if(url.protocol!=='https:'||url.hostname!=='drive.google.com')throw Error();}catch{toast('Use a shareable https://drive.google.com folder link.');return null;}}
    if(!drive&&!files.length){toast('Add your Drive link or select your Polaroid photos first.');return null;}
    const count=Number(variant.size.match(/\d+/)?.[0]);if(files.length&&files.length!==count&&!drive){toast('Choose '+count+' photos for this pack, or use a Drive folder.');return null;}
    return [drive?'Photo folder: '+drive:'',files.length?'Original photos to send on WhatsApp: '+files.map(f=>f.name).join(', '):''].filter(Boolean).join(' · ');
  }
  function productCategory(product) {
    if (state.category === 'All') return product.categories[0];
    return product.categories.includes(state.category) ? state.category : product.categories[0];
  }
  function applicableVariants(product) {
    if (state.category === 'Sticker Packs') return product.variants.filter(v => !String(v.finish).startsWith('Holographic'));
    if (state.category === 'Holographic Packs') return product.variants.filter(v => String(v.finish).startsWith('Holographic'));
    return product.variants;
  }
  function filteredProducts() {
    let list = products.filter(product => {
      if (state.category !== 'All' && !product.categories.includes(state.category)) return false;
      if (state.fandom && product.theme !== state.fandom) return false;
      if (state.savedOnly && !favourites.has(product.id)) return false;
      const haystack = `${product.name} ${product.theme} ${product.categories.join(' ')} ${product.description}`.toLowerCase();
      return haystack.includes(state.query.toLowerCase());
    });
    if (state.sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    if (state.sort === 'low') list.sort((a, b) => lowest(a) - lowest(b));
    if (state.sort === 'high') list.sort((a, b) => lowest(b) - lowest(a));
    return list;
  }
  function lowest(product) {
    const prices = applicableVariants(product).map(v => v.price).filter(Number.isFinite);
    return prices.length ? Math.min(...prices) : Number.MAX_SAFE_INTEGER;
  }
  function fastImage(image) {
    const optimised = {
      'assets/products/suncatcher-design-collection.png': 'assets/products/suncatcher-design-collection.webp',
      'assets/products/memoroids-display-mockup.png': 'assets/products/memoroids-display-mockup.webp',
      'assets/products/acrylic-magnetic-display-mockup.png': 'assets/products/acrylic-magnetic-display-mockup.webp',
      'assets/products/shadow-box-trio-concept.png': 'assets/products/shadow-box-trio-concept.webp'
    };
    return optimised[image] || image;
  }
  function imageMarkup(product, image, alt = product.name) {
    if(product.categories.some(c=>c.endsWith('Long Stickers')) && image){const count=Number(product.variants[0].size.match(/^\d+/)?.[0])||4;return `<div class="laptop-preview" data-strip-source="${escapeHtml(image)}" data-strip-count="${count}"><img src="${escapeHtml(image)}" alt="${escapeHtml(alt)} original complete artwork" loading="lazy"></div>`;}

    const sheet=(window.STICKER_PACKS||[]).find(p=>p.id===product.id&&p.kind!=='long'&&p.code_list?.length);if(sheet)return `<div class="laptop-preview" data-pack-id="${escapeHtml(sheet.id)}"><img src="${escapeHtml(sheet.image)}" alt="${escapeHtml(product.name)} original artwork" loading="lazy"></div>`;
    return image ? `<img src="${fastImage(image)}" alt="${alt}" loading="lazy" decoding="async" onerror="this.parentElement.innerHTML='<div class=&quot;unpictured&quot;><span>✦</span><small>Product image unavailable</small></div>'">` : '<div class="unpictured"><span>✦</span><small>Custom piece · image confirmed with your request</small></div>';
  }
  function optionMarkup(values, selected) {
    return values.map(value => `<option${value === selected ? ' selected' : ''}>${value}</option>`).join('');
  }
  function initialVariant(product) {
    return applicableVariants(product)[0] || product.variants[0];
  }
  function canBuyDirectly(product) {
    const buyable = ['Long Stickers','Sticker Packs','Holographic Packs','Suncatcher Stickers','Memoroids','Light Boxes'];
    return product.status === 'order' && product.categories.some(category => buyable.includes(category));
  }
  function cardMarkup(product) {
    const variant = initialVariant(product);
    const variants = applicableVariants(product);
    const sizes = [...new Set(variants.map(v => v.size))];
    const finishes = [...new Set(variants.map(v => v.finish))];
    const category = productCategory(product);
    const image = variant?.image || product.images?.[0];
    const status = product.status === 'soon' ? 'COMING SOON' : product.status === 'enquire' ? 'PREVIEW · ENQUIRE' : category.toUpperCase();
    return `<article class="card ${category.includes('Holographic') ? 'holo-card' : ''}" data-id="${product.id}" data-variant-id="${variant?.id||''}">
      <div class="card-photo"><button class="image-button" data-view="${product.id}" aria-label="View ${product.name}">${imageMarkup(product, image)}</button><span class="badge ${category.includes('Holographic') ? 'holo' : ''}">${status}</span><button class="save ${favourites.has(product.id) ? 'saved' : ''}" data-save="${product.id}" aria-label="${favourites.has(product.id) ? 'Remove from' : 'Save to'} favourites">${favourites.has(product.id) ? '♥' : '♡'}</button></div>
      <div class="card-info"><p class="eyebrow">${product.theme} / ${product.id}</p><h3><button data-view="${product.id}">${product.name}</button></h3><p class="brief">${product.description}</p>
      ${product.displayGallery?`<div class="magnet-carousel-controls" aria-label="Product photos"><button type="button" data-gallery-step="-1" aria-label="Previous photo">←</button><span data-gallery-index>1 / ${product.images.length}</span><button type="button" data-gallery-step="1" aria-label="Next photo">→</button></div><p class="fine">${product.galleryNote || 'Display examples · made with your photo · stand included'}</p>`:''}${product.designNames ? `<div class="magnet-carousel-controls"><button type="button" data-magnet-prev>←</button><span data-magnet-index>1 / ${product.images.length}</span><button type="button" data-magnet-next>→</button></div><select class="magnet-design" data-magnet-design aria-label="Magnet design">${product.designNames.map((name,i)=>`<option value="${i}">${name}</option>`).join('')}</select>` : ''}<div class="variant-controls"><label>Size<select data-size>${optionMarkup(sizes, variant?.size)}</select></label><label>Finish<select data-finish>${optionMarkup(finishes, variant?.finish)}</select></label></div>
      ${canBuyDirectly(product)&&!product.requiresSelection?quantityMarkup():''}<div class="card-bottom"><strong data-price>${priceMarkup(variant?.price, product)}</strong><span>${product.status === 'soon' ? '<button class="add" data-custom="' + product.id + '">Ask about launch</button>' : product.requiresSelection ? '<button class="add" data-view="' + product.id + '">Choose codes</button>' : !canBuyDirectly(product) || variant?.price == null ? '<button class="add" data-custom="' + product.id + '">' + (product.status === 'enquire' ? 'Enquire' : product.customType ? 'Personalise' : 'Request quote') + '</button>' : '<button class="add" data-add="' + product.id + '">Add to bag</button>'}</span></div><small>${product.unit}</small><button type="button" class="review-link" data-product-review="${product.id}">Customer reviews</button></div></article>`;
  }
  function renderProducts() {
    const list = filteredProducts(); grid.innerHTML = list.map(cardMarkup).join('');
    $('#resultCount').textContent = `${list.length} ${list.length === 1 ? 'piece' : 'pieces'}`;
    $('#empty').hidden = list.length !== 0;
    syncPurchaseCounters();requestAnimationFrame(watchReveals);
  }
  function renderCategories() {
    categoryHost.innerHTML = catalogue.categories.map(category => `<button class="${category === state.category ? 'active' : ''}" data-category="${category}" aria-pressed="${category === state.category}">${category}${category === 'Shadow Boxes' ? ' · Soon' : ''}</button>`).join('');
  }
  function selectVariant(card, prefer = 'size') {
    const product = byId(card.dataset.id);
    const size = card.querySelector('[data-size]').value;
    let finish = card.querySelector('[data-finish]').value;
    let variant = product.variants.find(v => v.size === size && v.finish === finish);
    if (!variant) variant = prefer === 'finish' ? product.variants.find(v => v.finish === finish) : product.variants.find(v => v.size === size);
    variant ||= product.variants[0];
    card.querySelector('[data-size]').value = variant.size; card.querySelector('[data-finish]').value = variant.finish;
    card.querySelector('[data-price]').innerHTML = priceMarkup(variant.price, product); card.classList.toggle('holo-card', String(variant.finish).startsWith('Holographic'));
    const image = card.querySelector('.card-photo img'); if (image && variant.image && !product.designNames && !product.displayGallery) image.src = fastImage(variant.image);
    card.dataset.variantId=variant.id;syncPurchaseCounters();return variant;
  }
  function addProduct(product, variant, quantity = 1, selection = '') {
    if(!Number.isInteger(quantity)||quantity<1)return;
    const key = `${product.id}|${variant.id}|${selection}`;
    const existing = cart.find(item => item.key === key && item.type === 'product');
    if (existing) existing.quantity += quantity;
    else cart.push({ type: 'product', key, productId: product.id, variantId: variant.id, quantity, selection });
    saveState(); updateCartCount(); syncPurchaseCounters(); haptic(); toast(`${quantity} × ${product.name} added to your bag`);
    const card=grid.querySelector(`[data-id="${product.id}"]`),button=card?.querySelector('[data-add]');
    if(button){button.textContent='✓ Added';clearTimeout(button.feedbackTimer);button.feedbackTimer=setTimeout(()=>button.textContent='Add to bag',2500);}
    const detailFeedback=$('#detailFeedback');if(detailFeedback)detailFeedback.textContent=`✓ ${quantity} × ${product.name} added to your bag.`;
    const feedback=$('#purchaseFeedback');if(feedback&&product.categories.includes('Light Boxes'))feedback.textContent=`✓ ${quantity} added. Your bag now has ${cart.reduce((n,i)=>n+i.quantity,0)} items.`;
    $('#openCart')?.classList.add('bag-updated');setTimeout(()=>$('#openCart')?.classList.remove('bag-updated'),1200);
    window.TPTAnalytics?.track('add_to_cart', { productId: product.id, variantId: variant.id, itemCount:quantity, value:(variant.price||0)*quantity });
  }
  function routeCustom(product, design = '') {
    $('#customType').value = product.customType || product.categories[0]; updateCustomSelectors();
    $('#customName').value = design ? `${product.name} · ${design}` : product.name; location.hash = 'custom'; toast('Tell us how you want this piece made');
  }
  grid.addEventListener('click',event=>{const arrow=event.target.closest('[data-gallery-step]');if(!arrow)return;const card=arrow.closest('.card'),product=byId(card.dataset.id);if(!product?.displayGallery)return;const index=(Number(card.dataset.galleryIndex||0)+Number(arrow.dataset.galleryStep)+product.images.length)%product.images.length;card.dataset.galleryIndex=String(index);card.querySelector('.card-photo img').src=fastImage(product.images[index]);card.querySelector('[data-gallery-index]').textContent=`${index+1} / ${product.images.length}`;});
  grid.addEventListener('click', event => {
    const arrow = event.target.closest('[data-magnet-prev],[data-magnet-next]'); if (!arrow) return;
    const card = arrow.closest('.card'), product = byId(card.dataset.id), select = card.querySelector('[data-magnet-design]');
    select.selectedIndex = (select.selectedIndex + (arrow.hasAttribute('data-magnet-next') ? 1 : -1) + product.images.length) % product.images.length;
    select.dispatchEvent(new Event('change', {bubbles:true}));
  });
  grid.addEventListener('change', event => { const card = event.target.closest('.card'); if (card) { selectVariant(card, event.target.hasAttribute('data-finish') ? 'finish' : 'size'); if (card.querySelector('[data-magnet-design]')) { const index = Number(card.querySelector('[data-magnet-design]').value); card.querySelector('.card-photo img').src = fastImage(byId(card.dataset.id).images[index]); card.querySelector('[data-magnet-index]').textContent = `${index+1} / ${byId(card.dataset.id).images.length}`; } } });
  grid.addEventListener('click', event => {
    const save = event.target.closest('[data-save]'); if (save) { const id = save.dataset.save; const added = !favourites.has(id); added ? favourites.add(id) : favourites.delete(id); saveState(); renderProducts(); if (added) window.TPTAnalytics?.track('wishlist_added', { productId: id }); return; }
    const review = event.target.closest('[data-product-review]');if(review){openProduct(byId(review.dataset.productReview));document.querySelector('#detailReviews')?.scrollIntoView({behavior:'smooth'});return;}
    const view = event.target.closest('[data-view]'); if (view) { const card = view.closest('.card'); openProduct(byId(view.dataset.view), Number(card?.dataset.galleryIndex||card?.querySelector('[data-magnet-design]')?.selectedIndex||0)); return; }
    const card = event.target.closest('.card'); if (!card) return;
    const product = byId(card.dataset.id); const variant = selectVariant(card);
    if (event.target.closest('[data-add]')) { if(product.id==='POL-001'){openProduct(product,0,true,variant.id);return;}const photos=photoSelection(card,product,variant);if(photos!==null)addProduct(product,variant,1,photos); }
    if (event.target.closest('[data-custom]')) routeCustom(product, magnetDesign(card));
  });
  categoryHost.addEventListener('click', event => { const button = event.target.closest('[data-category]'); if (!button) return; state.category = button.dataset.category; renderCategories(); renderProducts(); });
  document.addEventListener('click', event => {
    const categoryLink = event.target.closest('a[data-category]'); if (categoryLink) { state.category = categoryLink.dataset.category; renderCategories(); renderProducts(); }
    const customLink = event.target.closest('[data-custom-type]'); if (customLink) { $('#customType').value = customLink.dataset.customType; updateCustomSelectors(); }
    const close = event.target.closest('[data-close]'); if (close) document.getElementById(close.dataset.close).close();
  });
  $('#search').addEventListener('input', event => { state.query = event.target.value.trim(); renderProducts(); });
  $('#fandom').addEventListener('change', event => { state.fandom = event.target.value; renderProducts(); });
  $('#sort').addEventListener('change', event => { state.sort = event.target.value; renderProducts(); });
  $('#favFilter').addEventListener('click', event => { state.savedOnly = !state.savedOnly; event.currentTarget.setAttribute('aria-pressed', state.savedOnly); renderProducts(); });
  $('#clearFilters').addEventListener('click', () => { state = { category: 'All', query: '', fandom: '', sort: 'featured', savedOnly: false }; $('#search').value = ''; $('#fandom').value = ''; $('#sort').value = 'featured'; $('#favFilter').setAttribute('aria-pressed', 'false'); renderCategories(); renderProducts(); });

  function openProduct(product, designIndex = 0, startOrder = false, variantId = null) {
    currentProduct = product; const variant = product.variants.find(v=>v.id===variantId)||product.variants[0]; const images = product.images || [];
    const recent = safeParse('tpt-recent-v1', []).filter(id => id !== product.id); recent.unshift(product.id); localStorage.setItem('tpt-recent-v1', JSON.stringify(recent.slice(0, 8)));
    window.TPTAnalytics?.track('product_view', { productId: product.id });
    dialog.dataset.productId=product.id;dialog.dataset.variantId=variant.id;
    $('#productDetail').innerHTML = `<div class="detail-layout"><div class="detail-media">${imageMarkup(product, (product.designNames||product.displayGallery) ? images[designIndex] : variant.image || images[0])}<div class="thumbs">${images.map((image, index) => `<button data-thumb="${fastImage(image)}" aria-label="Show image ${index + 1}"><img src="${fastImage(image)}" alt="" loading="lazy" decoding="async"></button>`).join('')}${product.video ? `<button data-video="${product.video}">▶ Product video</button>` : ''}</div></div><div class="detail-info"><p class="eyebrow">${product.theme} / ${product.id}</p><h2>${product.name}</h2><p>${product.description}</p><div class="variant-controls"><label>Size<select id="detailSize">${optionMarkup([...new Set(product.variants.map(v => v.size))], variant.size)}</select></label><label>Finish<select id="detailFinish">${optionMarkup([...new Set(product.variants.map(v => v.finish))], variant.finish)}</select></label></div><div class="card-bottom"><strong id="detailPrice">${priceMarkup(variant.price, product)}</strong>${quantityMarkup()}<span id="detailAction"></span></div><p id="detailFeedback" role="status"></p>${product.id==='POL-001'?'<div id="photoOrderStep" class="photo-order-step" '+(startOrder?'':'hidden')+'>'+photoFields()+'</div>':''}${product.contents ? `<h4>Inside this package</h4><p>${product.contents.join(' · ')}</p>` : ''}${product.requiresUpload ? `<h4>Your artwork</h4><label class="selection-field"><span>Paste a shareable Drive link to your original designs. Or <a href="#custom" onclick="document.getElementById('productDialog').close()">use the custom request form</a> to select a local file. Original artwork is shared separately.</span><input id="detailArtwork" type="url" placeholder="https://drive.google.com/..."></label>` : ''}${product.requiresSelection ? `<h4>Sticker codes</h4><label class="selection-field"><span>Choose from <a href="${product.id==='PACK-SINGLE'?'catalogue.html?format=individual':'catalogue.html'}" target="_blank">the catalogue</a></span><textarea id="detailSelection" rows="3" placeholder="${product.selectionPrompt || 'Enter selected codes'}"></textarea></label>` : ''}${product.quality ? `<h4>Quality</h4><p>${product.quality}</p>` : ''}<h4>How to use or display</h4><p>${product.application}</p><h4>Care</h4><p>${product.care}</p><p class="fine">${product.unit} · Select your exact variant before adding.</p>${product.status==='order'?`<p class="fine delivery-promise">Dispatch usually takes 2–4 business days. If an item arrives damaged, send us your order number and clear photos of the packaging and product; we review it and confirm the resolution.</p>`:''}${catalogue.bundleOffer&&product.categories.includes(catalogue.bundleOffer.category)&&product.variants.some(v=>v.price===catalogue.bundleOffer.eligiblePrice)?`<p class="fine bundle-hint"><b>${catalogue.bundleOffer.label}.</b> Mix any regular ₹${catalogue.bundleOffer.eligiblePrice} sheets; the saving is applied in your bag.</p>`:''}<section class="product-reviews" id="detailReviews"></section></div></div>`;
    function syncDetail(prefer = 'size') {
      const size = $('#detailSize').value, finish = $('#detailFinish').value;
      let selected = product.variants.find(v => v.size === size && v.finish === finish);
      if (!selected) selected = prefer === 'finish' ? product.variants.find(v => v.finish === finish) : product.variants.find(v => v.size === size);
      selected ||= product.variants[0];
      dialog.dataset.variantId=selected.id;syncPurchaseCounters();
      $('#detailSize').value = selected.size; $('#detailFinish').value = selected.finish; $('#detailPrice').innerHTML = priceMarkup(selected.price, product); dialog.querySelector('.detail-media')?.classList.toggle('holo-selected', String(selected.finish).startsWith('Holographic'));
      $('#detailAction').innerHTML = product.status === 'soon' ? '<button class="add" id="detailCustom">Ask about launch</button>' : !canBuyDirectly(product) || selected.price == null ? `<button class="add" id="detailCustom">${product.status === 'enquire' ? 'Enquire' : product.customType ? 'Personalise' : 'Request quote'}</button>` : '<span class="detail-purchase"><button class="add" id="detailBuy">Buy now</button><button class="add secondary-add" id="detailAdd">Add to bag</button></span>';
      const photo = dialog.querySelector('.detail-main'); if (photo && selected.image && !product.designNames && !product.displayGallery) photo.src = fastImage(selected.image);
      const checkedSelection = () => {
        if (product.requiresUpload) { const link = $('#detailArtwork')?.value.trim(); if (!link || !/^https?:\/\//i.test(link)) { toast('Add a shareable artwork link, or use the custom request form'); return null; } return `Artwork: ${link}`; }
        if (!product.requiresSelection) return '';
        const codes = ($('#detailSelection')?.value || '').toUpperCase().split(/[\s,;]+/).filter(Boolean);
        const expected = Number(selected.size.match(/^\d+/)?.[0]);
        const known = new Set((window.STICKER_CATALOGUE || []).filter(item=>item.kind!=='long').map(item => item.code));
        if (codes.length !== expected || codes.some(code => !known.has(code))) {
          toast(`Choose ${expected} valid catalogue codes; repeats are welcome`); return null;
        }
        return codes.join(', ');
      };
      $('#detailAdd')?.addEventListener('click', () => { if(product.id==='POL-001'&&$('#photoOrderStep').hidden){$('#photoOrderStep').hidden=false;$('#photoOrderStep').scrollIntoView({behavior:'smooth'});$('#photoOrderStep input').focus();return;}const selection = product.id==='POL-001'?photoSelection(dialog,product,selected):checkedSelection(); if (selection === null) return; addProduct(product, selected, purchaseQuantity(dialog), selection); });
      $('#detailBuy')?.addEventListener('click', () => { if(product.id==='POL-001'&&$('#photoOrderStep').hidden){$('#photoOrderStep').hidden=false;$('#photoOrderStep').scrollIntoView({behavior:'smooth'});$('#photoOrderStep input').focus();return;}const selection = product.id==='POL-001'?photoSelection(dialog,product,selected):checkedSelection(); if (selection === null) return; addProduct(product, selected, purchaseQuantity(dialog), selection); window.TPTAnalytics?.track('buy_now_clicked', { productId: product.id, variantId: selected.id }); dialog.close(); window.TPTCheckout?.reset();renderCart(); cartDialog.showModal(); });
      $('#detailCustom')?.addEventListener('click', () => { dialog.close(); routeCustom(product, product.designNames?.[designIndex] || ''); });
    }
    const main = dialog.querySelector('.detail-media>img'); if (main) main.classList.add('detail-main');
    dialog.querySelectorAll('[data-thumb]').forEach(button => button.addEventListener('click', () => { const media = dialog.querySelector('.detail-media'); media.querySelector('video')?.remove();media.querySelector('.laptop-preview')?.remove(); const image = media.querySelector('.detail-main') || document.createElement('img'); image.className = 'detail-main'; image.src = button.dataset.thumb; if (product.designNames) designIndex = images.findIndex(src => fastImage(src) === button.dataset.thumb); image.alt = product.name; media.prepend(image); }));
    $('#detailSize').addEventListener('change', () => syncDetail('size')); $('#detailFinish').addEventListener('change', () => syncDetail('finish')); syncDetail(); window.TPTReviews?.mount($('#detailReviews'),product.id);dialog.showModal();
  }

  function cartLine(item) {
    if (item.type === 'custom') return `<article class="cart-item"><div class="unpictured"><span>✦</span></div><div><h3>${item.name}</h3><p>Custom · ${item.productType} · ${item.size} · ${item.finish} · Qty ${item.quantity}</p><p>Quote after review${item.fileName ? ` · Local reference: ${item.fileName}` : ''}</p><div class="quantity"><button class="remove" data-remove="${item.key}">Remove</button></div></div></article>`;
    const product = byId(item.productId), variant = product?.variants.find(v => v.id === item.variantId); if (!product || !variant) return '';
    const chosen=product.id==='PACK-SINGLE'?(window.STICKER_CATALOGUE||[]).find(d=>d.code===item.selection):null,image=chosen?.image||variant.image;
    return `<article class="cart-item">${image ? `<img src="${image}" alt="">` : '<div class="unpictured"><span>✦</span></div>'}<div><h3>${product.name}</h3><p>${product.id} · ${variant.size} · ${variant.finish}</p>${item.selection ? `<p>${chosen?'Sticker: '+escapeHtml(chosen.name||chosen.category)+' · ':'Selected designs: '}${escapeHtml(item.selection)}</p>` : ''}<p>${money(variant.price)} each · <b>${money(variant.price * item.quantity)}</b></p><div class="quantity"><button data-qty="${item.key}" data-delta="-1" aria-label="Decrease quantity">−</button><span>${item.quantity}</span><button data-qty="${item.key}" data-delta="1" aria-label="Increase quantity">+</button><button class="remove" data-remove="${item.key}">Remove</button></div></div></article>`;
  }
  const cartLines = () => cart.filter(item => item.type === 'product').map(item => { const product = byId(item.productId), variant = product?.variants.find(v => v.id === item.variantId); return { categories: product?.categories || [], unitPrice: variant?.price, quantity: item.quantity }; });
  const bundleDeal = () => window.TPTCartUtils.bundle(cartLines(), catalogue.bundleOffer);
  function renderCart() {
    cart=window.TPTCartUtils.normalize(cart,products);saveState();updateCartCount();if(!cart.length)window.TPTCheckout?.setStep(1);
    $('#checkoutNext').disabled=!cart.length;
    $('#cartItems').innerHTML = cart.length ? cart.map(cartLine).join('') : '<div class="empty"><h3>Your bag is waiting.</h3><p>Add a product or custom request to begin.</p></div>';
    let subtotal = cart.reduce((sum, item) => { if (item.type !== 'product') return sum; const product = byId(item.productId), variant = product?.variants.find(v => v.id === item.variantId); return sum + (variant?.price || 0) * item.quantity; }, 0);
    const gross = subtotal, deal = bundleDeal(), offer = catalogue.bundleOffer; subtotal -= deal.discount;
    const freeShipping = $('#customerCountry').value==='India'&&subtotal >= catalogue.freeShippingThreshold;
    $('#cartTotal').textContent = money(gross);
    $('#bundleRow').hidden = !deal.discount; $('#bundleSaving').textContent = '−' + money(deal.discount);
    // A coupon takes its percentage off the priced items after the bundle saving; the server works out the same figure when the order is placed.
    const coupon = window.TPTCoupon?.current() || null, couponOff = coupon?.type === 'percent' ? Math.min(subtotal, Math.round(subtotal * coupon.value / 100)) : 0;
    $('#couponRow').hidden = !coupon; if (coupon) { $('#couponLabel').textContent = `Coupon ${coupon.code} · ${coupon.label}`; $('#couponSaving').textContent = coupon.type === 'gift' ? 'Included' : '−' + money(couponOff); }
    $('#bundleNote').textContent = !offer || !deal.eligible ? '' : deal.toNext ? `Add ${deal.toNext} more ₹${offer.eligiblePrice} sheet${deal.toNext === 1 ? '' : 's'} to get ${offer.label.toLowerCase()}.` : `${offer.label}: applied to your bag.`;
    $('#shippingStatus').textContent = freeShipping ? 'FREE' : 'Calculated at confirmation';
    $('#shippingNote').textContent = $('#customerCountry').value!=='India'?'International availability and shipping are confirmed separately before payment.':freeShipping ? `You unlocked free shipping on product subtotals of ₹${catalogue.freeShippingThreshold}.` : `Add ${money(catalogue.freeShippingThreshold - subtotal)} more for free shipping. Otherwise shipping is calculated from your PIN code at order confirmation.`;
    $('#payableRow').hidden = !(freeShipping || deal.discount || coupon); $('#payableRow span').textContent = freeShipping ? 'Payable product total' : 'Product total before shipping'; $('#payableTotal').textContent = money(subtotal - couponOff);
    $('#downloadPdf').disabled = cart.length === 0; $('#continueWa').setAttribute('aria-disabled', cart.length === 0); $('#continueWa').href = buildWhatsApp();
  }
  function updateCartCount() { cart=window.TPTCartUtils.normalize(cart,products);const count=cart.reduce((sum,item)=>sum+item.quantity,0);$('#cartCount').textContent=count;if($('#checkoutNext'))$('#checkoutNext').disabled=count===0;if(!count){$('#purchaseFeedback').textContent='';$('#openCart').classList.remove('bag-updated');} }
  $('#openCart').addEventListener('click', () => { window.TPTCheckout?.reset();renderCart(); cartDialog.showModal(); });
  $('#cartItems').addEventListener('click', event => {
    const remove = event.target.closest('[data-remove]'); if (remove) {cart = cart.filter(item => item.key !== remove.dataset.remove);toast('Item removed from your bag');}
    const qty = event.target.closest('[data-qty]'); if (qty) { const item = cart.find(entry => entry.key === qty.dataset.qty); item.quantity = Math.max(0, Math.min(99, item.quantity + Number(qty.dataset.delta))); if(!item.quantity)cart=cart.filter(i=>i!==item); haptic(); }
    saveState(); updateCartCount(); syncPurchaseCounters(); renderCart();
  });
  let orderPdfLink='',orderPdfSignature='';
  document.querySelector('.customer').addEventListener('input',()=>{orderPdfLink='';orderPdfSignature='';});
  function buildWhatsApp() {
    const lines = [`Hi The Paper Theory! I'd like to enquire about this order:`];
    cart.forEach(item => {
      if (item.type === 'custom') lines.push(`• CUSTOM ${item.name} — ${item.productType}, ${item.size}, ${item.finish}, Qty ${item.quantity}${item.drive ? `\n  Drive: ${item.drive}` : ''}`);
      else { const product = byId(item.productId), variant = product?.variants.find(v => v.id === item.variantId); if (product && variant) lines.push(`• ${product.name} (${product.id}) — ${variant.size}, ${variant.finish}, Qty ${item.quantity}, ${money(variant.price * item.quantity)}${item.selection ? `\n  Selected designs: ${item.selection}` : ''}`); }
    });
    const subtotal = cart.reduce((sum, item) => { if (item.type !== 'product') return sum; const product = byId(item.productId), variant = product?.variants.find(v => v.id === item.variantId); return sum + (variant?.price || 0) * item.quantity; }, 0);
    const deal = bundleDeal(); if (deal.discount) lines.push(`Bundle saving (${catalogue.bundleOffer.label}): −${money(deal.discount)}`);
    const coupon = window.TPTCoupon?.current(); if (coupon) lines.push(`Coupon: ${coupon.code} (${coupon.label})`);
    const customer = collectCustomer();
    const address = [customer.house, customer.street, customer.landmark, customer.city, customer.district, customer.state, customer.pin, customer.country].filter(Boolean).join(', ');
    if (customer.name || address) lines.push('', `Delivery: ${customer.name || ''}${customer.phone ? ` · ${customer.phone}` : ''}`, address);
    if(orderPdfLink)lines.push('', 'Order PDF (link expires after 7 days): '+orderPdfLink);
    lines.push('', $('#customerCountry').value==='India'&&subtotal - deal.discount >= catalogue.freeShippingThreshold ? `Free shipping applies: product total is ${money(subtotal - deal.discount)}.` : 'Shipping will be calculated at order confirmation using my delivery PIN code.', 'Please confirm availability, shipping and payment details. I will share original photos/reference files and any extra customisation details in this WhatsApp chat.');
    return `https://wa.me/${catalogue.whatsapp}?text=${encodeURIComponent(lines.join('\n'))}`;
  }

  const customTypes = ['Name & occasion stickers','Matte Stickers','Glossy / Regular Stickers','Holographic Stickers','Suncatcher Stickers','Memoroids','Polaroids','Fridge Magnets','Acrylic Posters','Light Boxes','Shadow Boxes','Custom Packages / Bundles','Customer artwork sticker sheet'];
  $('#customType').innerHTML = customTypes.map(type => `<option>${type}</option>`).join('');
  function updateCustomSelectors() {
    const type = $('#customType').value; let sizes = ['1 inch','2 inches','3 inches','4 inches'], finishes = ['Matte'];
    if (type === 'Glossy / Regular Stickers') finishes = ['Glossy / Regular'];
    if (type === 'Holographic Stickers') { sizes = ['2 inches','4 inches']; finishes = ['Holographic']; }
    if (type === 'Suncatcher Stickers') { sizes = ['3 inches','4 inches','5 inches','4-piece shape pack']; finishes = ['Circular design','Heart','Cloud','Diamond','Star','Mixed shapes']; }
    if (type === 'Customer artwork sticker sheet') { sizes = ['16 stickers · 4 × 4 · 1 inch sheet','12 stickers · 3 × 4 · 2 inches sheet','6 stickers · 2 × 3 · 3 inches sheet']; finishes = ['Regular laminated · supplied artwork']; }
    if (type === 'Fridge Magnets') { sizes = ['3 × 4 inches','4 × 5 inches']; finishes = ['Plain','Bubble']; }
    if (type === 'Acrylic Posters') { sizes = ['A4 · 210 × 297 mm']; finishes = ['Acrylic']; }
    if (type === 'Light Boxes') { sizes = ['A4 · 210 × 297 mm']; finishes = ['Eren · Colour-changing','Goku · Colour-changing','Luffy · Colour-changing','Ram Mandir Waterfall · Colour-changing','Jai Shri Ram Mandir · Colour-changing']; }
    if (['Memoroids','Polaroids'].includes(type)) { sizes = ['Pack of 6','Pack of 12']; finishes = ['Photo prints']; }
    if (type === 'Shadow Boxes') { sizes = ['10 × 4 inches','8 × 8 inches','10 × 8 inches']; finishes = ['Layered shadow box · coming soon']; }
    if (type === 'Custom Packages / Bundles') { sizes = ['To discuss']; finishes = ['To discuss']; }
    if (type === 'Name & occasion stickers') { sizes = ['2 inches','3 inches','4 inches','To discuss']; finishes = ['Regular laminated','Holographic','To discuss']; }
    $('#customQtyLabel').textContent = type === 'Name & occasion stickers' ? 'A4 sheets (₹99 each)' : 'Quantity';
    $('#customNotes').placeholder = type === 'Name & occasion stickers' ? 'Name, age or message, theme or colours, and the date you need them by…' : 'Colours, design details, desired contents and quantities…';
    $('#customSize').innerHTML = sizes.map(size => `<option>${size}</option>`).join(''); $('#customFinish').innerHTML = finishes.map(finish => `<option>${finish}</option>`).join('');
  }
  $('#customType').addEventListener('change', updateCustomSelectors); updateCustomSelectors();
  $('#customFile').addEventListener('change', async event => {
    const file = event.target.files[0]; selectedUpload = null; $('#uploadPreview').hidden = true;
    if (!file) return; if (file.size > 10 * 1024 * 1024) { event.target.value = ''; $('#uploadStatus').textContent = 'Choose a file smaller than 10 MB.'; return; }
    const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
    selectedUpload = { name: file.name, type: file.type, data: file.type.startsWith('image/') && file.size <= 2 * 1024 * 1024 ? data : null };
    $('#uploadName').textContent = `${file.name} · local preview only`; $('#uploadImage').hidden = !selectedUpload.data; if (selectedUpload.data) $('#uploadImage').src = selectedUpload.data; $('#uploadPreview').hidden = false; $('#uploadStatus').textContent = 'Reference selected locally. Share the original through Drive or WhatsApp.';
  });
  $('#removeUpload').addEventListener('click', () => { selectedUpload = null; $('#customFile').value = ''; $('#uploadPreview').hidden = true; $('#uploadStatus').textContent = 'Reference removed.'; });
  $('#customForm').addEventListener('submit', event => {
    event.preventDefault(); const drive = $('#customDrive').value.trim();
    // Name and occasion stickers are designed by the shop, so a written brief is enough; other custom work needs a reference.
    const nameOrder = $('#customType').value === 'Name & occasion stickers';
    if (!drive && !selectedUpload && !(nameOrder && $('#customNotes').value.trim().length >= 5)) { $('#uploadStatus').textContent = nameOrder ? 'Tell us the name, message and theme in the notes box.' : 'Add a Drive link or choose a reference file.'; return; }
    if ($('#customType').value === 'Customer artwork sticker sheet') { const product = byId('PACK-UPLOAD'); const variant = product.variants.find(v => v.size === $('#customSize').value); addProduct(product, variant, Number($('#customQty').value), drive ? `Artwork: ${drive}` : `Original artwork to share: ${selectedUpload.name}`); }
    else if (nameOrder && byId('CUS-001')?.variants[0]?.price != null) { const product = byId('CUS-001'); addProduct(product, product.variants[0], Number($('#customQty').value), [`Sticker size: ${$('#customSize').value}`, `Finish: ${$('#customFinish').value}`, `Brief: ${$('#customNotes').value.trim()}`, drive && `Reference: ${drive}`, selectedUpload && `Reference file to share: ${selectedUpload.name}`].filter(Boolean).join(' · ')); }
    else cart.push({ type: 'custom', key: `custom-${Date.now()}`, productType: $('#customType').value, size: $('#customSize').value, finish: $('#customFinish').value, name: $('#customName').value.trim(), quantity: Number($('#customQty').value), drive, notes: $('#customNotes').value.trim(), fileName: selectedUpload?.name || '', preview: selectedUpload?.data || null });
    saveState(); updateCartCount(); event.target.reset(); selectedUpload = null; $('#uploadPreview').hidden = true; updateCustomSelectors(); $('#uploadStatus').textContent = nameOrder ? 'Added to your bag at ₹99 per A4 sheet. Place the order and we will send a design preview before printing.' : 'Custom request added to your bag. Original files still need to be shared through Drive or WhatsApp.'; toast('Custom request added to your bag');
  });
  function collectCustomer() {
    return {
      name: $('#customerName').value.trim(), phone: $('#customerPhone').value.trim(), email: $('#customerEmail').value.trim(),
      house: $('#customerHouse').value.trim(), street: $('#customerStreet').value.trim(), landmark: $('#customerLandmark').value.trim(),
      city: $('#customerCity').value.trim(), district: $('#customerDistrict').value.trim(), state: window.TPTCheckout?.stateValue()||$('#customerState').value.trim(), pin: $('#customerPin').value.trim(), country: $('#customerCountry').value.trim()
    };
  }
  function validateCustomer(customer) {
    const required = ['name','phone','email','house','street','city','district','state','pin','country'];
    const missing = required.filter(key => !customer[key]);
    if (missing.length) return missing.length===1&&missing[0]==='email'?'Please enter your email address so we can send your order confirmation and payment details.':'Please complete the required delivery fields.';
    if(!/^[+\d ()-]{7,20}$/.test(customer.phone))return 'Please enter a valid phone number with country code.';
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email))return 'Please enter a valid email address.';
    if (customer.country==='India'&&!/^\d{6}$/.test(customer.pin)) return 'Please enter a valid 6-digit Indian PIN code.';
    if(customer.country!=='India'&&!/^[A-Za-z0-9 -]{3,12}$/.test(customer.pin))return 'Please enter a valid postal code.';
    return '';
  }
  $('#downloadPdf').addEventListener('click', async event => {
    const customer = collectCustomer(), addressError = validateCustomer(customer); $('#addressError').textContent = addressError;
    if (addressError) { toast(addressError); return; }
    const button = event.currentTarget, label = button.textContent; button.disabled = true; button.textContent = 'Creating PDF…';
    try { window.TPTAnalytics?.track('checkout_started', checkoutDetail(customer)); await window.createOrderPdf(cart, products, customer); toast('Order PDF downloaded'); }
    catch (error) { console.error(error); toast('PDF could not be created. Please try again.'); }
    finally { button.disabled = false; button.textContent = label; }
  });
  function checkoutDetail(customer){return {itemCount:cart.reduce((n,i)=>n+i.quantity,0),productIds:[...new Set(cart.filter(i=>i.type==='product').map(i=>i.productId))],value:cart.reduce((n,i)=>n+(byId(i.productId)?.variants.find(v=>v.id===i.variantId)?.price||0)*i.quantity,0)-bundleDeal().discount,deliveryCity:customer.city,deliveryRegion:customer.state,deliveryCountry:customer.country};}
  $('#continueWa').addEventListener('click', async event => { if (!cart.length) { event.preventDefault(); toast('Your bag is empty'); return; } const customer=collectCustomer(),error=validateCustomer(customer);if(error){event.preventDefault();$('#addressError').textContent=error;window.TPTCheckout?.setStep(2);toast(error);return;}event.preventDefault();const signature=JSON.stringify({cart,customer});if(orderPdfLink&&orderPdfSignature===signature){window.open(buildWhatsApp(),'_blank');return;}const popup=window.open('about:blank','_blank');const link=$('#continueWa');link.textContent='Preparing order PDF…';try{const pdf=await window.createOrderPdf(cart,products,customer,{download:false});const response=await fetch('/api/order-pdf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pdf:pdf.base64})}),result=await response.json();if(!response.ok)throw Error(result.error||'PDF sharing unavailable');orderPdfLink=location.origin+result.path;orderPdfSignature=signature;link.href=buildWhatsApp();if(popup)popup.location.href=link.href;else{toast('PDF ready. Click Confirm order again to open WhatsApp.');}window.TPTAnalytics?.track('whatsapp_clicked',{...checkoutDetail(customer),surface:'checkout'});}catch(error){popup?.close();toast('Could not create the PDF link. Please retry, or download the PDF and send it manually.');}finally{link.textContent='Confirm order on WhatsApp ↗';} });

  const heroSlides = [
    {image:'assets/sticker-packs/anime-heroes-laptop.webp',label:'ORIGINAL STICKERS · FROM ₹99',title:'Your fandom. On your laptop.',link:'#stickerPacks',text:'Explore sticker packs ↗'},
    { image:'assets/lightbox/lightbox-eren-on.webp', label:'FLAGSHIP · A4 · ₹999', title:'Eren Light Box.', link:'#lightboxExperience', text:'Experience Eren ↗', design:'eren' },
    { image:'assets/lightbox/lightbox-goku-on.webp', label:'FLAGSHIP · REMOTE INCLUDED', title:'Goku Light Box.', link:'#lightboxExperience', text:'Experience Goku ↗', design:'goku' },
    { image:'assets/lightbox/lightbox-luffy-on.webp', label:'FLAGSHIP · COLOUR-CHANGING', title:'Luffy Light Box.', link:'#lightboxExperience', text:'Experience Luffy ↗', design:'luffy' },
    { image:'assets/products/suncatcher-design-collection.webp', label:'SUNLIGHT, REIMAGINED', title:'A little window magic.', link:'#shop', text:'Explore suncatchers ↗', category:'Suncatcher Stickers' },
    { image:'assets/sticker-packs/anime-heroes.webp', label:'12–16 STICKERS · FROM ₹99', title:'Sticker packs, not clutter.', link:'#stickerPacks', text:'Explore sticker packs ↗' },
    { image:'assets/products/joey-how-you-doin.jpg', label:'FAVOURITE MOMENTS, FRAMED', title:'Your fridge, but happier.', link:'#shop', text:'Shop photo magnets ↗', category:'Fridge Magnets' },
    { image:'assets/products/acrylic-magnetic-display-mockup.webp', label:'A4 / MAGNETIC / ₹399', title:'Art that takes up space.', link:'#shop', text:'See acrylic displays ↗', category:'Acrylic Posters' }
  ]; let heroIndex = 0, heroPaused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function renderHero() { const slide = heroSlides[heroIndex], photo = $('#heroPhoto'), link = $('#heroLink'); photo.classList.remove('swap'); void photo.offsetWidth; photo.src = slide.image;const prior=photo.parentElement.querySelector('.hero-laptop');if(prior)prior.remove();photo.hidden=Boolean(slide.packId);if(slide.packId){const host=document.createElement('div');host.className='laptop-preview hero-laptop';host.dataset.packId=slide.packId;photo.before(host);window.TPTLaptopPreview?.refresh();} photo.classList.add('swap'); photo.alt = slide.title; $('#heroLabel').textContent = slide.label; $('#heroTitle').textContent = slide.title; link.textContent = slide.text; link.href = slide.link; if (slide.category) link.dataset.category = slide.category; else delete link.dataset.category; if (slide.design) link.dataset.heroDesign = slide.design; else delete link.dataset.heroDesign; $('#heroIndex').textContent = `${String(heroIndex + 1).padStart(2,'0')} / ${String(heroSlides.length).padStart(2,'0')}`; $('#heroPause').textContent = heroPaused ? '▶' : 'Ⅱ'; $('#heroPause').setAttribute('aria-label', heroPaused ? 'Play carousel' : 'Pause carousel'); }
  function moveHero(delta) { heroIndex = (heroIndex + delta + heroSlides.length) % heroSlides.length; renderHero(); }
  $('#heroPrev').addEventListener('click', () => moveHero(-1)); $('#heroNext').addEventListener('click', () => moveHero(1)); $('#heroPause').addEventListener('click', () => { heroPaused = !heroPaused; renderHero(); }); setInterval(() => { if (!heroPaused) moveHero(1); }, 5500);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function createFallingMagic() {
    if (reduceMotion) return;
    const layer = document.createElement('div'); layer.className = 'falling-layer'; layer.setAttribute('aria-hidden', 'true');
    for (let index = 0; index < 28; index += 1) {
      const petal = document.createElement('span');
      petal.className = `falling-petal petal-tone-${index % 4}`;
      const drift = -45 + (index % 8) * 13, sway = 18 + (index % 6) * 8, size = 9 + (index % 5) * 3;
      petal.style.cssText = `--x:${(index * 37) % 101}%;--delay:${-(index * .79).toFixed(2)}s;--duration:${(11 + (index % 8) * 1.2).toFixed(2)}s;--size:${size}px;--petal-h:${Math.round(size * .72)}px;--drift:${drift}px;--drift-end:${Math.round(drift * -.45)}px;--sway:${sway}px;--sway-back:${Math.round(sway * -.7)}px;--spin:${220 + (index % 5) * 55}deg`;
      layer.appendChild(petal);
    }
    document.body.prepend(layer);
  }
  const revealObserver = !reduceMotion && matchMedia('(min-width: 701px)').matches && 'IntersectionObserver' in window ? new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add('is-visible'); revealObserver.unobserve(entry.target); } }), { threshold: .04, rootMargin: '0px 0px 80px' }) : null;
  function watchReveals() { document.querySelectorAll('.section, .card').forEach((element, index) => { if (element.classList.contains('is-visible')) return; element.classList.add('reveal'); element.style.setProperty('--reveal-delay', `${Math.min(index % 4, 3) * 65}ms`); if (revealObserver) revealObserver.observe(element); else element.classList.add('is-visible'); }); }
  if (!reduceMotion && matchMedia('(hover:hover)').matches) {
    const showcase = $('.hero-showcase'); document.querySelector('.hero').addEventListener('pointermove', event => { const bounds = event.currentTarget.getBoundingClientRect(), x = (event.clientX - bounds.left) / bounds.width - .5, y = (event.clientY - bounds.top) / bounds.height - .5; showcase.style.setProperty('--tilt-x', `${y * -2.2}deg`); showcase.style.setProperty('--tilt-y', `${x * 2.2}deg`); });
    document.querySelector('.hero').addEventListener('pointerleave', () => { showcase.style.setProperty('--tilt-x', '0deg'); showcase.style.setProperty('--tilt-y', '0deg'); });
  }
  const themes = [...new Set(products.map(product => product.theme))].sort(); $('#fandom').insertAdjacentHTML('beforeend', themes.map(theme => `<option>${theme}</option>`).join(''));
  window.TPTStore = { addProduct, byId, openCart: () => { window.TPTCheckout?.reset();renderCart(); cartDialog.showModal(); }, toast, purchaseQuantity, syncPurchaseCounters, renderCart, collectCustomer, validateCustomer, buildWhatsApp, checkoutDetail, getCart:()=>structuredClone(window.TPTCartUtils.normalize(cart,products)), clearCart:()=>{cart=[];saveState();updateCartCount();syncPurchaseCounters();renderCart();}, getItemCount:()=>window.TPTCartUtils.normalize(cart,products).reduce((n,i)=>n+i.quantity,0), renderProducts, setCategory: category => { state.category = category; renderCategories(); renderProducts(); location.hash = 'shop'; } };
  saveState();createFallingMagic(); renderCategories(); renderProducts(); updateCartCount(); renderHero(); watchReveals();
  window.addEventListener('storage',event=>{if(event.key==='tpt-cart-v4'){cart=window.TPTCartUtils.normalize(safeParse('tpt-cart-v4',[]),products);updateCartCount();syncPurchaseCounters();if(cartDialog.open)renderCart();}});
  const requestedProduct = new URLSearchParams(location.search).get('product');
  if (requestedProduct && byId(requestedProduct)) openProduct(byId(requestedProduct));
  const sheetsParam = new URLSearchParams(location.search).get('stickerSheets');
  if (sheetsParam) {
    try {
      const sheets = JSON.parse(sheetsParam), designs = window.STICKER_CATALOGUE || [];
      if (!Array.isArray(sheets) || !sheets.length || sheets.length > 100) throw Error('Invalid sheets');
      const orders=sheets.flatMap(sheet=>{
        if(!Array.isArray(sheet.codes)||!sheet.codes.length||sheet.codes.length>99)throw Error('Invalid codes');
        const items=sheet.codes.map(code=>designs.find(s=>s.code===code));
        if(items.some(x=>!x))throw Error('Unknown code');
        let product,variant;
        if(sheet.kind==='individual'){if(!['regular','laminated'].includes(sheet.finish)||items.some(x=>x.kind==='long'))throw Error('Individual stickers use regular designs');product=byId('PACK-SINGLE');variant=product?.variants.find(v=>v.id===(sheet.finish==='laminated'?'LAM-ONE':'REG-ONE'));if(!product||!variant)throw Error('Unavailable individual stickers');const counts=new Map();sheet.codes.forEach(c=>counts.set(c,(counts.get(c)||0)+1));return [...counts].map(([code,quantity])=>({product,variant,quantity,selection:code}));}
        if(sheet.kind==='long'){
          const pack=(window.STICKER_PACKS||[]).find(p=>p.id===sheet.packId&&p.kind==='long');
          if(!pack||!['regular','holo'].includes(sheet.finish)||sheet.codes.length!==pack.count||!sheet.codes.every(c=>pack.code_list.includes(c)))throw Error('Invalid long pack');
          product=byId(pack.id);variant=product?.variants.find(v=>v.id===(sheet.finish==='holo'?'HOLO':'REG'));
        }else{
          if(![6,12,16].includes(sheet.codes.length)||items.some(x=>x.kind==='long')||!['regular','holo'].includes(sheet.finish))throw Error('Invalid regular sheet');
          product=byId('PACK-CUSTOM');variant=product?.variants.find(v=>v.id===`${sheet.finish==='holo'?'HOLO':'REG'}-${sheet.codes.length}`);
        }
        if(!product||!variant)throw Error('Unavailable sheet');return {product,variant,selection:sheet.codes.join(', ')};
      });
      orders.forEach(order=>addProduct(order.product,order.variant,order.quantity||1,order.selection));
      window.TPTCheckout?.reset();renderCart(); cartDialog.showModal();
    } catch (error) { toast('Could not add those sheets. Please choose designs again.'); }
    history.replaceState(null, '', location.pathname + location.hash);
  }
  if (new URLSearchParams(location.search).has('uploadSheet')) { $('#customType').value = 'Customer artwork sticker sheet'; updateCustomSelectors(); history.replaceState(null, '', location.pathname + location.hash); }
  const chosenCodes = new URLSearchParams(location.search).get('stickerCodes');
  if (chosenCodes) {
    const codes = chosenCodes.toUpperCase().split(',').map(code => code.trim()).filter(Boolean);
    const known = new Set((window.STICKER_CATALOGUE || []).filter(item=>item.kind!=='long').map(item => item.code));
    if ([6, 12, 16].includes(codes.length) && codes.every(code => known.has(code))) {
      openProduct(byId('PACK-CUSTOM'));
      $('#detailSize').value = byId('PACK-CUSTOM').variants.find(v => v.id === `REG-${codes.length}`)?.size;
      $('#detailSize').dispatchEvent(new Event('change'));
      $('#detailSelection').value = codes.join(', ');
    }
    history.replaceState(null, '', location.pathname + location.hash);
  }
})();
