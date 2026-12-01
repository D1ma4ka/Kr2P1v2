export const businessPostJoins=`JOIN business_verification_reviews ow ON ow.id=bpst.business_id
 LEFT JOIN venues bv ON bv.id=ow.venue_id LEFT JOIN breweries bb ON bb.id=ow.brewery_id
 CROSS JOIN business_communication_policy policy`;
export const businessPostVisible=(allowTest:string)=>`bpst.state='published' AND bpst.hidden_at IS NULL AND ow.state='verified'
 AND CASE WHEN bpst.kind='news' THEN policy.news ELSE policy.marketing END AND
 ((bv.status='verified' AND bv.duplicate_of IS NULL AND (NOT bv.is_test OR ${allowTest}))
  OR (bb.verification_status='verified' AND bb.duplicate_of IS NULL))`;
