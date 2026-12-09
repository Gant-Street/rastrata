package cli

// Monthly allocation schedules: prepaid expenses, fixed-asset depreciation, and deferred revenue.
//
//	rastrata schedules list
//	rastrata schedules get       --input '{"scheduleId":"..."}'
//	rastrata schedules preview   --input '{"amount":"1200.00","startsOn":"2026-01-01","endsOn":"2026-12-31"}'
//	rastrata schedules create    --input FILE|-
//	rastrata schedules recognize --input '{"throughOn":"2026-03-31"}'
//	rastrata schedules revise    --input FILE|-
func init() {
	RegisterAlias("schedules list", "schedules.list")
	RegisterAlias("schedules get", "schedules.get")
	RegisterAlias("schedules preview", "schedules.preview")
	RegisterAlias("schedules create", "schedules.create")
	RegisterAlias("schedules recognize", "schedules.recognize")
	RegisterAlias("schedules revise", "schedules.revise")
}
