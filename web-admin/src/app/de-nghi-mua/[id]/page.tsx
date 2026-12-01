'use client';
import { useParams } from 'next/navigation';
import { PurchaseRequestDetailDialog } from '../../../components/purchase-requests/purchase-request-detail-dialog';
import { useSmartBack } from '../../../components/ui/back-button';
export default function Page(){const {id}=useParams<{id:string}>();const {goBack}=useSmartBack('/de-nghi-mua');return <PurchaseRequestDetailDialog id={id} onClose={goBack} onChanged={()=>{}}/>;}
