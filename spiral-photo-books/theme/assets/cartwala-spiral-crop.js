(() => {
  const {drawCrop,placement} = window.CartwalaSpiralRender;
  const defaults = {zoom:1,panX:0,panY:0,rotation:0,brightness:100,contrast:100,saturation:100};
  const minZoom=1, maxZoom=6;
  const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
  const midpoint = (a,b) => ({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
  const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);

  function mount(root,{entry,apply,decode}) {
    const $=(key)=>root.querySelector(`[data-${key}]`);
    const dialog=$('crop-dialog'), canvas=$('crop-surface');
    const points=new Map();
    let current;
    let gesture;
    let replacing=false;
    const controls = [
      ['crop-zoom','zoom'],['crop-brightness','brightness'],
      ['crop-contrast','contrast'],['crop-saturation','saturation']
    ];

    function repaint() {
      if (!current) return;
      const {photo,width,height}=current;
      drawCrop(canvas,photo,width,height);
      $('crop-position').textContent=`Photo ${current.index+1} of ${current.count} · ${current.label}`;
      for(const [id,key] of controls) {
        $(id).value=photo[key];
        $(id+'-value').textContent=key==='zoom' ? `${photo.zoom.toFixed(2)}×` : `${photo[key]}%`;
      }
      $('crop-apply-next').disabled=replacing || !entry(current.index+1);
      const source=placement({...photo,image:{width:photo.width,height:photo.height}},current.area.w,current.area.h);
      const dpi=300/source.scale;
      $('crop-resolution').textContent=dpi<180 ? 'This crop may print soft. Zoom out or use a higher-resolution photo.' : '';
    }

    function open(index) {
      const found=entry(index);
      if (!found || replacing) return false;
      const {w,h}=found.area;
      const scale=900/Math.max(w,h);
      current={...found,index,width:Math.max(1,Math.round(w*scale)),height:Math.max(1,Math.round(h*scale)),
        photo:{...defaults,...found.photo}};
      points.clear();
      gesture=null;
      $('crop-feedback').textContent='';
      repaint();
      if(!dialog.open) dialog.showModal();
      canvas.focus({preventScroll:true});
      return true;
    }

    function canvasPoint(clientX,clientY) {
      const rect=canvas.getBoundingClientRect();
      return {x:(clientX-rect.left)*canvas.width/rect.width,y:(clientY-rect.top)*canvas.height/rect.height};
    }

    function transform(initial,anchor,target,zoom) {
      const w=canvas.width,h=canvas.height;
      const old=placement(initial,w,h);
      const z=clamp(zoom,minZoom,maxZoom);
      const room=placement({...initial,zoom:z},w,h);
      const ratio=z/initial.zoom;
      const centerX=target.x+(old.x-anchor.x)*ratio;
      const centerY=target.y+(old.y-anchor.y)*ratio;
      Object.assign(current.photo,{
        zoom:z,
        panX:room.roomX ? clamp((centerX-w/2)*200/room.roomX,-100,100) : 0,
        panY:room.roomY ? clamp((centerY-h/2)*200/room.roomY,-100,100) : 0
      });
      repaint();
    }

    function startGesture() {
      const [a,b]=points.values();
      gesture=a ? {initial:{...current.photo},center:b ? midpoint(a,b) : a,distance:b ? Math.max(1,distance(a,b)) : null} : null;
    }

    canvas.addEventListener('pointerdown',event=>{
      if (!current || replacing || (event.pointerType==='mouse' && event.button!==0) || points.size>=2) return;
      event.preventDefault();
      points.set(event.pointerId,canvasPoint(event.clientX,event.clientY));
      canvas.setPointerCapture(event.pointerId);
      startGesture();
    });
    canvas.addEventListener('pointermove',event=>{
      if (!gesture || replacing || !points.has(event.pointerId)) return;
      event.preventDefault();
      points.set(event.pointerId,canvasPoint(event.clientX,event.clientY));
      const [a,b]=points.values();
      const zoom=b ? gesture.initial.zoom*distance(a,b)/gesture.distance : gesture.initial.zoom;
      transform(gesture.initial,gesture.center,b ? midpoint(a,b) : a,zoom);
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture']) {
      canvas.addEventListener(type,event=>{if(points.delete(event.pointerId)) startGesture();});
    }
    canvas.addEventListener('wheel',event=>{
      if(!current || replacing) return;
      event.preventDefault();
      const point=canvasPoint(event.clientX,event.clientY);
      const delta=event.deltaY*(event.deltaMode===1 ? 16 : event.deltaMode===2 ? canvas.clientHeight : 1);
      transform({...current.photo},point,point,current.photo.zoom*Math.exp(-delta*.002));
    },{passive:false});
    canvas.addEventListener('keydown',event=>{
      if(!current || replacing) return;
      const center={x:canvas.width/2,y:canvas.height/2};
      const keys={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]};
      if(event.key==='+' || event.key==='=' || event.key==='-') {
        const factor=event.key==='-' ? 1/1.12 : 1.12;
        transform({...current.photo},center,center,current.photo.zoom*factor);
      } else if(Object.hasOwn(keys,event.key)) {
        const [x,y]=keys[event.key];
        transform({...current.photo},center,{x:center.x+x,y:center.y+y},current.photo.zoom);
      } else return;
      event.preventDefault();
    });
    for(const [id,key] of controls) {
      $(id).addEventListener('input',()=>{
        if(!current || replacing) return;
        if(key==='zoom') {
          const center={x:canvas.width/2,y:canvas.height/2};
          transform({...current.photo},center,center,Number($(id).value));
        } else {
          current.photo[key]=Number($(id).value);
          repaint();
        }
      });
    }
    $('crop-rotate').addEventListener('click',()=>{
      if(!current || replacing) return;
      Object.assign(current.photo,{rotation:(current.photo.rotation+90)%360,panX:0,panY:0});
      repaint();
    });
    $('crop-reset').addEventListener('click',()=>{if(current && !replacing){Object.assign(current.photo,defaults);repaint();}});
    $('crop-change').addEventListener('click',()=>$('crop-file').click());
    $('crop-file').addEventListener('change',async event=>{
      const file=event.target.files[0];
      event.target.value='';
      if(!file || !current || replacing) return;
      replacing=true;
      $('crop-apply').disabled=true;
      $('crop-apply-next').disabled=true;
      $('crop-feedback').textContent='Opening photo…';
      try {
        current.photo={...defaults,...await decode(file,current.index)};
        $('crop-feedback').textContent='';
      } catch (error) {
        $('crop-feedback').textContent=error.message;
      } finally {
        replacing=false;
        $('crop-apply').disabled=false;
        repaint();
      }
    });
    function commit(next) {
      if(!current || replacing) return;
      apply(current.index,current.photo);
      if(!next || !open(current.index+1)) dialog.close();
    }
    $('crop-apply').addEventListener('click',()=>commit(false));
    $('crop-apply-next').addEventListener('click',()=>commit(true));
    $('crop-close').addEventListener('click',()=>{if(!replacing) dialog.close();});
    dialog.addEventListener('cancel',event=>{if(replacing) event.preventDefault();});
    dialog.addEventListener('close',()=>{current=null;points.clear();gesture=null;});
    return {open};
  }
  window.CartwalaSpiralCrop={mount};
})();
