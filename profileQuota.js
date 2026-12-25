const LIMITED_PROFILE_COUNT = 20;
function profileEntitlements(status = {}) {
  const licenseType = String(status.licenseType || status.type || '').trim().toLowerCase();
  const isLifetime = licenseType === 'lifetime' || licenseType === 'vĩnh viễn';
  return { licenseType, isLifetime, profileLimit: isLifetime ? null : LIMITED_PROFILE_COUNT, unlimitedProfiles: isLifetime };
}
function assertProfileCapacity(status, current, requested) {
  if (!status) return; // Standalone stores have no licensing integration; production always supplies one.
  const quantity = Number(requested);
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw Error('Số lượng profile không hợp lệ.');
  const reject = (code, message, limit) => { const error = Error(message); Object.assign(error, { code, statusCode: 403, profileLimit: limit, currentProfiles: current }); throw error; };
  if (!status.isActivated || status.isExpired || status.isBlocked) reject('LICENSE_REQUIRED', status.message || 'Bản quyền chưa kích hoạt hoặc không còn hợp lệ.');
  const { profileLimit } = profileEntitlements(status);
  if (quantity && profileLimit !== null && current + quantity > profileLimit) reject('PROFILE_LIMIT_REACHED', 'Gói hiện tại chỉ được tối đa 20 profile. Hiện có ' + current + ', bạn đang thêm ' + quantity + '. Chỉ bản quyền vĩnh viễn được tạo không giới hạn profile.', profileLimit);
}
module.exports = { profileEntitlements, assertProfileCapacity };
