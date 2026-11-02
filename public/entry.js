(() => {
  const form=document.getElementById('entry-form'),input=document.getElementById('entry-code'),button=document.getElementById('entry-submit'),feedback=document.getElementById('entry-feedback');
  if(new URLSearchParams(location.search).get('error')==='invalid'){feedback.textContent='口令不正确，请重试。';input.setAttribute('aria-invalid','true');}
  input.addEventListener('input',()=>{input.removeAttribute('aria-invalid');feedback.textContent='';});
  form.addEventListener('submit',async event=>{
    event.preventDefault();button.disabled=true;button.textContent='正在进入…';feedback.textContent='';
    try{
      const response=await fetch('/api/entry',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:input.value,next:new URLSearchParams(location.search).get('next')||'/'})});
      const data=await response.json();if(!response.ok)throw Error(data.error||'暂时无法进入，请重试。');location.replace(data.next);
    }catch(error){feedback.textContent=error.message;input.setAttribute('aria-invalid','true');input.focus();input.select();button.disabled=false;button.textContent='进入朋友桌';}
  });
})();
