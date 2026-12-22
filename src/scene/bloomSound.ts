/**
 * bloomSound.ts - the world's bloom refuses what is not a number (scene/worldBloom.tsx patches its first step with this).
 */

/**
 * The line that reads the frame, and the same line refusing a texel that is not a number or is without end. One such
 * texel, from any shader of ours or of a shard, shrunk and blurred by the bloom's levels, is a sharp black square a
 * hundred pixels wide (the sprites' tails, PR #1365; the Skiff on the owner's phone, 2026-12-22). Read from the bits
 * (every exponent bit set), which no compiler may reason away as it may isnan or a comparison. A texel that is a number
 * is untouched, so the picture is the same.
 */
export const LUMINANCE_READ = 'vec4 texel=texture2D(inputBuffer,vUv);'
export const LUMINANCE_READ_SOUND = 'vec4 texel=texture2D(inputBuffer,vUv);if(any(equal(floatBitsToUint(texel)&uvec4(0x7f800000u),uvec4(0x7f800000u))))texel=vec4(0.0);'
