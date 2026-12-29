import React from 'react';
import { ShieldCheck } from 'lucide-react';
import {
  SOCIAL_PLATFORM_MAP,
  SUPPORTED_SOCIAL_PLATFORMS,
  SocialPlatformId,
  normalizeSocialPlatformName,
  parseAndValidateSocialAccount,
} from '../../utils/socialVerification';

export interface SocialAccountFormEntry {
  platform: SocialPlatformId | '';
  value: string;
}

export interface SocialAccountFieldErrors {
  platform1?: string;
  value1?: string;
  platform2?: string;
  value2?: string;
}

interface SocialAccountsFieldsProps {
  account1: SocialAccountFormEntry;
  account2: SocialAccountFormEntry;
  onChangeAccount1: (next: SocialAccountFormEntry) => void;
  onChangeAccount2: (next: SocialAccountFormEntry) => void;
  errors?: SocialAccountFieldErrors;
  idPrefix?: string;
  disabled?: boolean;
}

/**
 * Reusable mandatory two-platform Social Media Verification selector.
 * Platform selected for Account 1 is excluded/disabled from Account 2
 * (and vice versa) so vendors always submit two different platforms.
 */
export const SocialAccountsFields: React.FC<SocialAccountsFieldsProps> = ({
  account1,
  account2,
  onChangeAccount1,
  onChangeAccount2,
  errors,
  idPrefix = 'social',
  disabled = false,
}) => {
  const [touched, setTouched] = React.useState<{ value1: boolean; value2: boolean }>({
    value1: false,
    value2: false,
  });

  const normP1 = normalizeSocialPlatformName(account1.platform);
  const normP2 = normalizeSocialPlatformName(account2.platform);

  const cfg1 = normP1 ? SOCIAL_PLATFORM_MAP[normP1] : null;
  const cfg2 = normP2 ? SOCIAL_PLATFORM_MAP[normP2] : null;

  const liveError1 = touched.value1
    ? (() => {
        const res = parseAndValidateSocialAccount(account1.platform, account1.value);
        return res.valid ? undefined : res.error;
      })()
    : undefined;

  const liveError2 = touched.value2
    ? (() => {
        const res = parseAndValidateSocialAccount(account2.platform, account2.value);
        return res.valid ? undefined : res.error;
      })()
    : undefined;

  const handleSelectPlatform1 = (rawVal: string) => {
    const nextPlatform = (rawVal || '') as SocialPlatformId | '';
    onChangeAccount1({ ...account1, platform: nextPlatform });
  };

  const handleSelectPlatform2 = (rawVal: string) => {
    const nextPlatform = (rawVal || '') as SocialPlatformId | '';
    onChangeAccount2({ ...account2, platform: nextPlatform });
  };

  const renderSlot = (
    slot: 1 | 2,
    entry: SocialAccountFormEntry,
    otherPlatform: SocialPlatformId | null,
    cfg: (typeof SOCIAL_PLATFORM_MAP)[SocialPlatformId] | null,
    onSelectPlatform: (val: string) => void,
    onChangeValue: (val: string) => void,
    onBlurValue: () => void,
    platformError?: string,
    valueError?: string
  ) => {
    const platformId = `${idPrefix}-platform-${slot}`;
    const valueId = `${idPrefix}-value-${slot}`;
    const platformErrId = `${platformId}-err`;
    const valueErrId = `${valueId}-err`;

    return (
      <div className="p-3 rounded-xl bg-white border border-[#EAE6F0] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#24212B]">
            Social Account {slot} <span className="text-[#C53030]" aria-hidden="true">*</span>
          </span>
          <span className="text-[11px] font-medium text-[#5B37B7]">Required</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-4 min-w-0">
            <label
              htmlFor={platformId}
              className="block text-[11px] font-medium text-[#24212B] mb-1"
            >
              Platform
            </label>
            <select
              id={platformId}
              data-testid={`${idPrefix}-platform-${slot}`}
              disabled={disabled}
              value={entry.platform}
              aria-required="true"
              aria-invalid={Boolean(platformError)}
              aria-describedby={platformError ? platformErrId : undefined}
              onChange={(e) => onSelectPlatform(e.target.value)}
              className={`w-full px-3 py-2.5 text-xs rounded-xl border bg-white text-[#24212B] focus:outline-none focus:border-[#A981FF] focus:ring-2 focus:ring-[#D0BCFC]/60 min-h-[40px] ${
                platformError ? 'border-[#C53030]' : 'border-[#EAE6F0]'
              }`}
            >
              <option value="">Select platform</option>
              {SUPPORTED_SOCIAL_PLATFORMS.map((p) => {
                const isTakenByOther = otherPlatform === p.id;
                return (
                  <option
                    key={p.id}
                    value={p.id}
                    disabled={isTakenByOther}
                  >
                    {p.label}{isTakenByOther ? (slot === 1 ? ' (selected in Account 2)' : ' (selected in Account 1)') : ''}
                  </option>
                );
              })}
            </select>
            {platformError && (
              <p
                id={platformErrId}
                role="alert"
                className="text-[11px] text-[#C53030] mt-1 font-medium"
              >
                {platformError}
              </p>
            )}
          </div>

          <div className="sm:col-span-8 min-w-0">
            <label
              htmlFor={valueId}
              className="block text-[11px] font-medium text-[#24212B] mb-1"
            >
              Username or Profile Link
            </label>
            <input
              id={valueId}
              data-testid={`${idPrefix}-value-${slot}`}
              type="text"
              disabled={disabled}
              value={entry.value}
              aria-required="true"
              aria-invalid={Boolean(valueError)}
              aria-describedby={valueError ? valueErrId : undefined}
              onChange={(e) => onChangeValue(e.target.value)}
              onBlur={onBlurValue}
              placeholder={
                cfg
                  ? cfg.handlePlaceholder
                  : '@examplebusiness or https://...'
              }
              autoComplete="off"
              className={`w-full px-3 py-2.5 text-xs rounded-xl border bg-white text-[#24212B] placeholder:text-[#8E8699] focus:outline-none focus:border-[#A981FF] focus:ring-2 focus:ring-[#D0BCFC]/60 min-h-[40px] ${
                valueError ? 'border-[#C53030]' : 'border-[#EAE6F0]'
              }`}
            />
            {valueError ? (
              <p
                id={valueErrId}
                role="alert"
                className="text-[11px] text-[#C53030] mt-1 font-medium"
              >
                {valueError}
              </p>
            ) : cfg ? (
              <p className="text-[11px] text-[#716B7B] mt-1">{cfg.handleHelp}</p>
            ) : null}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid={`${idPrefix}-verification-section`}
      className="space-y-3 p-3.5 rounded-xl bg-[#FAF8F4] border border-[#EAE6F0]"
    >
      <div className="flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 text-[#A981FF] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <h4 className="text-xs font-semibold text-[#24212B]">
            Social Media Verification
          </h4>
          <p className="text-[11px] text-[#5B5466] mt-0.5 leading-relaxed">
            Provide two active business accounts on <strong>two different social media platforms</strong>. Enter either a username/handle or a direct public profile link for each account. These are reviewed privately by our verification team and are never displayed publicly on your storefront.
          </p>
        </div>
      </div>

      {renderSlot(
        1,
        account1,
        normP2,
        cfg1,
        handleSelectPlatform1,
        (value) => onChangeAccount1({ ...account1, value }),
        () => setTouched((prev) => ({ ...prev, value1: true })),
        errors?.platform1,
        errors?.value1 ?? liveError1
      )}

      {renderSlot(
        2,
        account2,
        normP1,
        cfg2,
        handleSelectPlatform2,
        (value) => onChangeAccount2({ ...account2, value }),
        () => setTouched((prev) => ({ ...prev, value2: true })),
        errors?.platform2,
        errors?.value2 ?? liveError2
      )}

      <p className="text-[11px] text-[#716B7B]">
        We never ask for social media passwords, verification codes, or login tokens.
      </p>
    </div>
  );
};
