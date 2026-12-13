-- Security fix: public.fresh_xray_results shows reports from the last 7 days. A view runs with
-- its owner's rights, so it still answers the public (anon) key even though the xray_results
-- table behind it is locked. The app does not use this view from the browser.
--
-- Nothing is dropped. To undo:
--   GRANT SELECT ON public.fresh_xray_results TO anon, authenticated;
REVOKE ALL ON public.fresh_xray_results FROM anon, authenticated;
