import { FileText, FolderOpen, ShieldCheck, Trash2, Upload, Users, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { deleteReferenceCctp, getOrganization, listReferenceCctps, shareReferenceCctp } from '../api/client';
import { droppedFiles, useReferenceImport } from '../hooks/useReferenceImport';
import { ImportProgress } from './ImportProgress';
import '../reference-drop.css';

export function ReferenceCctpLibrary({onClose,onCountChange}) {
  const [items,setItems]=useState([]);
  const [loading,setLoading]=useState(true);
  const [dragging,setDragging]=useState(false);
  const [error,setError]=useState('');
  const [teamRole,setTeamRole]=useState(null);
  useEffect(()=>{getOrganization().then(team=>setTeamRole(team?.organization?team.role:null)).catch(()=>{})},[]);
  const canShare=teamRole==='admin'||teamRole==='validator';
  const toggleShare=async item=>{setError('');try{const updated=await shareReferenceCctp(item.id,!item.shared);setItems(list=>list.map(entry=>entry.id===item.id?{...entry,shared:updated.shared}:entry))}catch(reason){setError(reason.message)}};
  const picker=useRef();
  const confirmation=useRef(null);
  const deletingRef=useRef(false);
  const [pendingDelete,setPendingDelete]=useState(null);
  const [deleting,setDeleting]=useState(false);
  const [deleteError,setDeleteError]=useState('');
  useEffect(()=>{if(pendingDelete)confirmation.current?.showModal();else confirmation.current?.close()},[pendingDelete]);
  const cancelDelete=()=>{if(!deletingRef.current){setPendingDelete(null);setDeleteError('')}};
  const refresh=()=>listReferenceCctps().then(values=>{setItems(values);onCountChange?.(values.length)}).catch(reason=>setError(reason.message)).finally(()=>setLoading(false));
  useEffect(()=>{refresh()},[]);
  const importer=useReferenceImport({onReady:refresh,onSettled:refresh});
  const folder=useRef();

  const uploadFiles=async selectedFiles=>{
    const files=Array.from(selectedFiles||[]);
    setDragging(false);setError('');
    if(!files.length)return;
    const message=await importer.add(selectedFiles.folder?Object.assign(files,{folder:true}):files);if(message)setError(message);
  };
  const upload=event=>{uploadFiles([...event.target.files]);event.target.value=''};
  const drop=event=>{event.preventDefault();event.stopPropagation();droppedFiles(event.dataTransfer).then(uploadFiles)};
  const remove=async()=>{
    if(!pendingDelete||deletingRef.current)return;
    deletingRef.current=true;setDeleting(true);setDeleteError('');
    try{
      await deleteReferenceCctp(pendingDelete.id);
      const next=items.filter(item=>item.id!==pendingDelete.id);
      setItems(next);onCountChange?.(next.length);setPendingDelete(null);
    }catch(reason){setDeleteError(reason.message||'La suppression a échoué. Réessayez.')}
    finally{deletingRef.current=false;setDeleting(false)}
  };  const dragProps={onDragEnter:event=>{event.preventDefault();setDragging(true)},onDragOver:event=>{event.preventDefault();event.dataTransfer.dropEffect='copy';setDragging(true)},onDragLeave:event=>{event.preventDefault();if(!event.currentTarget.contains(event.relatedTarget))setDragging(false)},onDrop:drop};

  return <div className={`reference-library-layer ${dragging?'is-dragging':''}`} {...dragProps}>
    <div className="reference-backdrop" onClick={onClose}/>
    <aside className="reference-library">
      <header><div><small>PERSONNALISATION</small><h2>Vos modèles de CCTP</h2></div><button onClick={onClose}><X size={18}/></button></header>
      <p data-models-purpose>Ajoutez vos anciens CCTP : Calepin reprend leur page de garde, leur mise en forme et leur style dans vos prochains documents. Leurs ouvrages de plâtrerie apparaissent aussi dans « Reprendre un ancien ouvrage ». Ils ne remplissent aucun projet sans votre accord. Pour qu’un document renseigne un projet (programme, CCTP d’une opération, plans), ajoutez-le dans l’onglet « Documents » de ce projet.</p>
      <div className="reference-privacy"><ShieldCheck size={17}/><span><b>Privés par défaut</b><small data-models-privacy>Un modèle n’est visible que de vous, sauf si vous choisissez de le partager avec votre agence : ses membres peuvent alors l’utiliser aussi. Pour rédiger dans votre style, des extraits et le profil de vos modèles sont transmis au service d’IA utilisé par Calepin.</small></span></div>
      {!loading&&items.length===0&&<p className="muted">Facultatif : sans modèle, Calepin utilise sa présentation standard.</p>}
      <input ref={picker} hidden multiple type="file" accept=".pdf,.docx,.xlsx,.csv" onChange={upload}/><input ref={folder} hidden multiple type="file" webkitdirectory="" data-reference-folder onChange={upload}/>
      <button className={`reference-upload ${dragging?'is-dragging':''}`} onClick={()=>picker.current.click()}><Upload size={19}/><span><b>Glissez-déposez vos CCTP sur toute la page</b><small>ou cliquez pour choisir plusieurs fichiers PDF ou Word. Un devis ou une DPGF Excel ajoute ses prix à votre bibliothèque.</small></span></button>
      <button type="button" className="reference-folder" data-reference-folder-open onClick={()=>folder.current.click()}><FolderOpen size={16}/> Choisir un dossier entier</button>
      <ImportProgress rows={importer.rows} busy={importer.busy} onRetry={importer.retry}/>
      {error&&<div className="login-error">{error}</div>}
      <section className="reference-list">{loading?<p>Chargement…</p>:items.filter(item=>item.status==='ready').length===0?<div className="reference-empty"><FileText size={28}/><b>Aucun modèle ajouté</b><span>Importez un ou plusieurs CCTP représentatifs de votre manière de travailler.</span></div>:items.filter(item=>item.status==='ready').map(item=><article key={item.id} data-reference={item.filename} data-shared={item.shared?'true':'false'}><FileText size={18}/><span><b>{item.filename}</b><small>{Math.max(1,Math.round(item.size/1024))} Ko · Présentation et rédaction analysées{item.shared&&<> · <em className="reference-shared-badge">{item.mine?'Partagé avec l’équipe':`Partagé par ${item.ownerEmail||'un collègue'}`}</em></>}</small></span>{item.mine&&canShare&&<button data-share onClick={()=>toggleShare(item)} title={item.shared?'Ne plus partager avec l’équipe':'Partager avec l’équipe'} aria-label={`${item.shared?'Ne plus partager':'Partager avec l’équipe'} le modèle ${item.filename}`}><Users size={15}/></button>}{item.mine&&<button onClick={()=>{setDeleteError('');setPendingDelete(item)}} title="Supprimer" aria-label={`Supprimer le modèle ${item.filename}`}><Trash2 size={15}/></button>}</article>)}</section>
    </aside>
    <dialog ref={confirmation} className="confirm-dialog reference-delete-dialog" aria-labelledby="reference-delete-title" aria-describedby="reference-delete-description" onCancel={event=>{event.preventDefault();cancelDelete()}} onClick={event=>{if(event.target===event.currentTarget){const rect=event.currentTarget.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)cancelDelete()}}}>
      <button className="confirm-close" onClick={cancelDelete} disabled={deleting} aria-label="Fermer"><X size={18}/></button>
      <span className="confirm-icon"><Trash2 size={22}/></span>
      <h2 id="reference-delete-title">Supprimer ce modèle CCTP ?</h2>
      <p id="reference-delete-description">Voulez-vous vraiment supprimer <strong style={{overflowWrap:'anywhere'}}>« {pendingDelete?.filename} »</strong> de vos modèles de référence ?</p>
      {deleteError&&<div className="confirm-error" role="alert">{deleteError}</div>}
      <div className="confirm-actions"><button className="confirm-cancel" autoFocus onClick={cancelDelete} disabled={deleting}>Annuler</button><button className="confirm-delete" onClick={remove} disabled={deleting}><Trash2 size={15}/>{deleting?'Suppression…':'Supprimer'}</button></div>
    </dialog>
    {dragging&&<div className="reference-page-drop"><Upload size={34}/><b>Déposez vos CCTP</b><span>PDF ou Word · plusieurs fichiers acceptés</span></div>}
  </div>;
}
