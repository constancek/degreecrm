import { DEAL_STAGE_LABEL, OPEN_DEAL_STAGES } from "@/lib/deal-stages";

/** New lead: who, what, where it came from. `fixedCustomer`: started from a customer's page. */
/** Lead source box: free text, with the company's sources from Settings offered as you type. */
export function DealSourceInput({ sources, value }: { sources: string[]; value?: string }) {
  return (
    <label>
      <span className="label">Lead source</span>
      <input name="source" className="input" list={sources.length ? "deal-sources" : undefined} defaultValue={value} maxLength={200} placeholder="Website, Thumbtack, referral…" autoComplete="off" />
      {sources.length > 0 && (
        <datalist id="deal-sources">
          {sources.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      )}
    </label>
  );
}

/** `pipelineStages`: the deal goes into one of the owner's own pipelines, so the stage list is that pipeline's. */
export function NewDealFields({ fixedCustomer, sources = [], pipelineStages }: { fixedCustomer?: string; sources?: string[]; pipelineStages?: { id: string; name: string }[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="sm:col-span-2">
        <span className="label">Deal name</span>
        <input name="title" className="input" required maxLength={200} placeholder="e.g. Kitchen remodel" />
      </label>
      {fixedCustomer ? (
        <div className="text-sm sm:col-span-2">
          <span className="label">Customer</span>
          <p>{fixedCustomer}</p>
        </div>
      ) : (
        <>
          <label>
            <span className="label">Customer name</span>
            <input name="customerName" className="input" maxLength={200} />
          </label>
          <label>
            <span className="label">Phone</span>
            <input name="customerPhone" type="tel" className="input" maxLength={40} />
          </label>
          <label>
            <span className="label">Email</span>
            <input name="customerEmail" type="email" className="input" maxLength={200} />
          </label>
          <label>
            <span className="label">Street</span>
            <input name="street" className="input" maxLength={200} />
          </label>
          <label>
            <span className="label">City</span>
            <input name="city" className="input" defaultValue="Cincinnati" maxLength={100} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className="label">State</span>
              <input name="state" className="input" defaultValue="OH" maxLength={2} />
            </label>
            <label>
              <span className="label">ZIP</span>
              <input name="zip" className="input" inputMode="numeric" maxLength={10} />
            </label>
          </div>
        </>
      )}
      <DealSourceInput sources={sources} />
      <label>
        <span className="label">Stage</span>
        {pipelineStages ? (
          <select name="pipelineStageId" className="input" defaultValue={pipelineStages[0]?.id}>
            {pipelineStages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        ) : (
          <select name="stage" className="input" defaultValue="cold">
            {OPEN_DEAL_STAGES.map((s) => (
              <option key={s} value={s}>
                {DEAL_STAGE_LABEL[s]}
              </option>
            ))}
          </select>
        )}
      </label>
      <label>
        <span className="label">Expected value ($)</span>
        <input name="value" className="input" inputMode="decimal" />
      </label>
      <label className="sm:col-span-2">
        <span className="label">Notes</span>
        <textarea name="notes" className="input" rows={3} maxLength={10_000} />
      </label>
    </div>
  );
}
